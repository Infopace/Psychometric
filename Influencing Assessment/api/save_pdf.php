<?php
// api/save_pdf.php — Influencing Tactics Assessment
// Receives the PDF via multipart + JSON metadata. Stores OUTSIDE the web root.

require __DIR__ . '/_common.php';
require_post();
rate_limit('save_pdf', 10);

$token = (string)($_POST['token'] ?? '');
verify_token_or_403($token);

if (empty($_FILES['pdf']) || !is_array($_FILES['pdf'])) {
    json_response(400, ['success' => false, 'error' => 'No PDF file provided']);
}
$file = $_FILES['pdf'];
if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
    influence_log('WARN', 'upload error', ['code' => $file['error'] ?? null]);
    json_response(400, ['success' => false, 'error' => 'PDF upload failed']);
}
if (!is_uploaded_file($file['tmp_name'])) {
    json_response(400, ['success' => false, 'error' => 'Invalid upload']);
}
if ($file['size'] > 20 * 1024 * 1024) {
    json_response(400, ['success' => false, 'error' => 'File too large (max 20 MB)']);
}
if ($file['size'] < 100) {
    json_response(400, ['success' => false, 'error' => 'File too small to be a valid PDF']);
}

$fh = @fopen($file['tmp_name'], 'rb');
if (!$fh) json_response(500, ['success' => false, 'error' => 'Could not read upload']);
$sig = fread($fh, 5);
fclose($fh);
if (strpos($sig, '%PDF-') !== 0) {
    json_response(400, ['success' => false, 'error' => 'Invalid file type (not a PDF)']);
}
if (function_exists('finfo_open')) {
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    if ($finfo) {
        $mime = finfo_file($finfo, $file['tmp_name']);
        finfo_close($finfo);
        if ($mime !== 'application/pdf') {
            json_response(400, ['success' => false, 'error' => 'Invalid file type']);
        }
    }
}

$meta = json_decode($_POST['meta'] ?? '{}', true) ?: [];
$cleanName = clean_text($meta['name'] ?? 'unknown', 100);
$nameSlug = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $cleanName);
$nameSlug = substr($nameSlug ?: 'unknown', 0, 50);

$submittedAt = date('Ymd_His');
$rand        = bin2hex(random_bytes(4));
$filename    = "INFLUENCE_{$nameSlug}_{$submittedAt}_{$rand}.pdf";

$pdfDir = getenv('INFLUENCE_PDF_DIR') ?: '';
if ($pdfDir === '') {
    $parent = realpath(__DIR__ . '/../..');
    if ($parent === false) {
        influence_log('ERROR', 'realpath failed', ['dir' => __DIR__]);
        json_response(500, ['success' => false, 'error' => 'Storage is not configured correctly. Please contact the site administrator.']);
    }
    $pdfDir = $parent . DIRECTORY_SEPARATOR . 'influencing-data' . DIRECTORY_SEPARATOR . 'pdfs';
}
if (!is_dir($pdfDir)) {
    if (!@mkdir($pdfDir, 0750, true)) {
        influence_log('ERROR', 'pdf dir create failed', ['dir' => $pdfDir]);
        json_response(500, ['success' => false, 'error' => 'Storage is not configured correctly. Please contact the site administrator.']);
    }
}
if (!is_writable($pdfDir)) {
    influence_log('ERROR', 'pdf dir not writable', ['dir' => $pdfDir]);
    json_response(500, ['success' => false, 'error' => 'Storage is not configured correctly. Please contact the site administrator.']);
}

$destPath = $pdfDir . '/' . $filename;
if (!move_uploaded_file($file['tmp_name'], $destPath)) {
    influence_log('ERROR', 'move_uploaded_file failed', ['dest' => $destPath]);
    json_response(500, ['success' => false, 'error' => 'Failed to save PDF']);
}
@chmod($destPath, 0640);

// Audit log — records the per-group Column I/II totals + primary tactics.
$groupNames = ['Friendliness','Bargaining','Reason','Assertiveness','Sanctions','HigherAuthority','Coalition'];
function clean_group_totals($in, $groupNames) {
    $out = [];
    $in = is_array($in) ? $in : [];
    foreach ($groupNames as $g) {
        $out[$g] = is_numeric($in[$g] ?? null) ? (int)$in[$g] : null;
    }
    return $out;
}
$totalsI  = clean_group_totals($meta['totalsI']  ?? null, $groupNames);
$totalsII = clean_group_totals($meta['totalsII'] ?? null, $groupNames);
$auditLine = json_encode([
    'ts'          => date('c'),
    'filename'    => $filename,
    'size'        => $file['size'],
    'name'        => $cleanName,
    'phone'       => clean_text($meta['phone']       ?? '', 30),
    'email'       => clean_text($meta['email']       ?? '', 200),
    'company'     => clean_text($meta['company']     ?? '', 200),
    'designation' => clean_text($meta['designation'] ?? '', 200),
    'totalsI'     => $totalsI,
    'totalsII'    => $totalsII,
    'primaryI'    => clean_text($meta['primaryI']  ?? '', 60),
    'primaryII'   => clean_text($meta['primaryII'] ?? '', 60),
    'ip'          => $_SERVER['REMOTE_ADDR'] ?? '',
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

@file_put_contents($pdfDir . '/submissions.jsonl', $auditLine . "\n", FILE_APPEND | LOCK_EX);

influence_log('INFO', 'pdf saved', ['filename' => $filename, 'size' => $file['size'], 'dir' => $pdfDir]);

json_response(200, ['success' => true, 'message' => 'PDF saved', 'filename' => $filename]);
