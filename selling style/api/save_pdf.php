<?php
// api/save_pdf.php — My Selling Style assessment
// Receives the final PDF via multipart/form-data + JSON metadata. Stores it
// OUTSIDE the web root (see README-DEPLOY.md).

require __DIR__ . '/_common.php';
require_post();
rate_limit('save_pdf', 10);

$token = (string)($_POST['token'] ?? '');
verify_token_or_403($token);

// ── Validate uploaded file ────────────────────────────────────────────────────
if (empty($_FILES['pdf']) || !is_array($_FILES['pdf'])) {
    json_response(400, ['status' => 'error', 'message' => 'No PDF file provided']);
}
$file = $_FILES['pdf'];
if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
    selling_log('WARN', 'upload error', ['code' => $file['error'] ?? null]);
    json_response(400, ['status' => 'error', 'message' => 'PDF upload failed']);
}
if (!is_uploaded_file($file['tmp_name'])) {
    json_response(400, ['status' => 'error', 'message' => 'Invalid upload']);
}
if ($file['size'] > 20 * 1024 * 1024) {
    json_response(400, ['status' => 'error', 'message' => 'File too large (max 20 MB)']);
}
if ($file['size'] < 100) {
    json_response(400, ['status' => 'error', 'message' => 'File too small to be a valid PDF']);
}

// Magic-byte check
$fh = @fopen($file['tmp_name'], 'rb');
if (!$fh) json_response(500, ['status' => 'error', 'message' => 'Could not read upload']);
$sig = fread($fh, 5);
fclose($fh);
if (strpos($sig, '%PDF-') !== 0) {
    json_response(400, ['status' => 'error', 'message' => 'Invalid file type (not a PDF)']);
}
// Stronger finfo check
if (function_exists('finfo_open')) {
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    if ($finfo) {
        $mime = finfo_file($finfo, $file['tmp_name']);
        finfo_close($finfo);
        if ($mime !== 'application/pdf') {
            json_response(400, ['status' => 'error', 'message' => 'Invalid file type']);
        }
    }
}

// ── Metadata + sanitised filename ─────────────────────────────────────────────
$meta = json_decode($_POST['meta'] ?? '{}', true) ?: [];
$cleanName = clean_text($meta['name'] ?? 'unknown', 100);
$nameSlug = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $cleanName);
$nameSlug = substr($nameSlug ?: 'unknown', 0, 50);

$submittedAt = date('Ymd_His');
$rand        = bin2hex(random_bytes(4));
$filename    = "SELLING_{$nameSlug}_{$submittedAt}_{$rand}.pdf";

// ── Resolve storage path (outside web root, no insecure fallback) ─────────────
$pdfDir = getenv('SELLING_PDF_DIR') ?: '';
if ($pdfDir === '') {
    $parent = realpath(__DIR__ . '/../..');
    if ($parent === false) {
        selling_log('ERROR', 'realpath failed', ['dir' => __DIR__]);
        json_response(500, ['status' => 'error', 'message' => 'Storage is not configured correctly. Please contact the site administrator.']);
    }
    $pdfDir = $parent . DIRECTORY_SEPARATOR . 'selling-data' . DIRECTORY_SEPARATOR . 'pdfs';
}
if (!is_dir($pdfDir)) {
    if (!@mkdir($pdfDir, 0750, true)) {
        selling_log('ERROR', 'pdf dir create failed', ['dir' => $pdfDir]);
        json_response(500, ['status' => 'error', 'message' => 'Storage is not configured correctly. Please contact the site administrator.']);
    }
}
if (!is_writable($pdfDir)) {
    selling_log('ERROR', 'pdf dir not writable', ['dir' => $pdfDir]);
    json_response(500, ['status' => 'error', 'message' => 'Storage is not configured correctly. Please contact the site administrator.']);
}

$destPath = $pdfDir . '/' . $filename;
if (!move_uploaded_file($file['tmp_name'], $destPath)) {
    selling_log('ERROR', 'move_uploaded_file failed', ['dest' => $destPath]);
    json_response(500, ['status' => 'error', 'message' => 'Failed to save PDF']);
}
@chmod($destPath, 0640);

// ── Audit log (JSONL) ─────────────────────────────────────────────────────────
$scores = is_array($meta['scores'] ?? null) ? $meta['scores'] : [];
$auditLine = json_encode([
    'ts'          => date('c'),
    'filename'    => $filename,
    'size'        => $file['size'],
    'name'        => $cleanName,
    'phone'       => clean_text($meta['phone']       ?? '', 30),
    'email'       => clean_text($meta['email']       ?? '', 200),
    'company'     => clean_text($meta['company']     ?? '', 200),
    'designation' => clean_text($meta['designation'] ?? '', 200),
    'top_style'   => clean_text($meta['top_style']   ?? '', 10),
    'scores'      => [
        'AM'  => is_numeric($scores['AM']  ?? null) ? (int)$scores['AM']  : null,
        'AD'  => is_numeric($scores['AD']  ?? null) ? (int)$scores['AD']  : null,
        'ADV' => is_numeric($scores['ADV'] ?? null) ? (int)$scores['ADV'] : null,
        'SA'  => is_numeric($scores['SA']  ?? null) ? (int)$scores['SA']  : null,
    ],
    'ip'          => $_SERVER['REMOTE_ADDR'] ?? '',
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

@file_put_contents($pdfDir . '/submissions.jsonl', $auditLine . "\n", FILE_APPEND | LOCK_EX);

selling_log('INFO', 'pdf saved', ['filename' => $filename, 'size' => $file['size'], 'dir' => $pdfDir]);

json_response(200, [
    'status'   => 'success',
    'message'  => 'PDF saved',
    'filename' => $filename,
]);
