<?php
// api/save_pdf.php — Adaptability Style assessment
//
// Receives the final PDF binary via multipart/form-data plus a JSON metadata
// field. Saves the PDF to the storage directory which should sit OUTSIDE the
// web root (see README-DEPLOY.md).

require __DIR__ . '/_common.php';
require_post();
rate_limit('save_pdf', 10);

$token = (string)($_POST['token'] ?? '');
verify_token_or_403($token);

// ── Validate uploaded file ────────────────────────────────────────────────────
if (empty($_FILES['pdf']) || !is_array($_FILES['pdf'])) {
    json_response(400, ['error' => 'No PDF file provided']);
}
$file = $_FILES['pdf'];
if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
    style_log('WARN', 'upload error', ['code' => $file['error'] ?? null]);
    json_response(400, ['error' => 'PDF upload failed', 'code' => $file['error']]);
}
if (!is_uploaded_file($file['tmp_name'])) {
    json_response(400, ['error' => 'Invalid upload']);
}
if ($file['size'] > 20 * 1024 * 1024) {
    json_response(400, ['error' => 'File too large (max 20 MB)']);
}
if ($file['size'] < 100) {
    json_response(400, ['error' => 'File too small to be a valid PDF']);
}

// PDF magic-byte check (%PDF-)
$fh = @fopen($file['tmp_name'], 'rb');
if (!$fh) json_response(500, ['error' => 'Could not read upload']);
$sig = fread($fh, 5);
fclose($fh);
if (strpos($sig, '%PDF-') !== 0) {
    json_response(400, ['error' => 'Invalid file type (not a PDF)']);
}
// Stronger mime check via finfo
if (function_exists('finfo_open')) {
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    if ($finfo) {
        $mime = finfo_file($finfo, $file['tmp_name']);
        finfo_close($finfo);
        if ($mime !== 'application/pdf') {
            json_response(400, ['error' => 'Invalid file type']);
        }
    }
}

// ── Parse metadata, sanitise PII fields server-side ───────────────────────────
$metaRaw = $_POST['meta'] ?? '{}';
$meta = json_decode($metaRaw, true) ?: [];

$cleanName = clean_text($meta['name'] ?? 'unknown', 100);
$nameSlug = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $cleanName);
$nameSlug = substr($nameSlug ?: 'unknown', 0, 50);

// Collision-proof filename: timestamp + random suffix
$submittedAt = date('Ymd_His');
$rand        = bin2hex(random_bytes(4));
$filename    = "STYLE_{$nameSlug}_{$submittedAt}_{$rand}.pdf";

// ── Resolve storage path ─────────────────────────────────────────────────────
// One location only, sibling to the web root. Never falls back to inside the
// web root — silently dropping files in a less-secure location is worse than
// refusing to save and surfacing a clear error.
$pdfDir = getenv('STYLE_PDF_DIR') ?: '';
if ($pdfDir === '') {
    $parent = realpath(__DIR__ . '/../..');
    if ($parent === false) {
        style_log('ERROR', 'realpath failed for parent dir', ['dir' => __DIR__]);
        json_response(500, [
            'error' => 'Storage is not configured correctly. Please contact the site administrator.',
        ]);
    }
    $pdfDir = $parent . DIRECTORY_SEPARATOR . 'adaptability-data' . DIRECTORY_SEPARATOR . 'pdfs';
}

if (!is_dir($pdfDir)) {
    if (!@mkdir($pdfDir, 0750, true)) {
        style_log('ERROR', 'pdf dir create failed', ['dir' => $pdfDir]);
        json_response(500, [
            'error' => 'Storage is not configured correctly. Please contact the site administrator.',
        ]);
    }
}

if (!is_writable($pdfDir)) {
    style_log('ERROR', 'pdf dir not writable', ['dir' => $pdfDir]);
    json_response(500, [
        'error' => 'Storage is not configured correctly. Please contact the site administrator.',
    ]);
}

$destPath = $pdfDir . '/' . $filename;
if (!move_uploaded_file($file['tmp_name'], $destPath)) {
    style_log('ERROR', 'move_uploaded_file failed', ['dest' => $destPath]);
    json_response(500, ['error' => 'Failed to save PDF']);
}
@chmod($destPath, 0640);

// ── Audit log (JSONL — one line per submission) ──────────────────────────────
// Used in place of a database for "who submitted when" queries.
$scores = is_array($meta['scores'] ?? null) ? $meta['scores'] : [];
$auditLine = json_encode([
    'ts'           => date('c'),
    'filename'     => $filename,
    'size'         => $file['size'],
    'name'         => $cleanName,
    'phone'        => clean_text($meta['phone']       ?? '', 30),
    'email'        => clean_text($meta['email']       ?? '', 200),
    'company'      => clean_text($meta['company']     ?? '', 200),
    'designation'  => clean_text($meta['designation'] ?? '', 200),
    'scores'       => [
        'S1' => is_numeric($scores['S1'] ?? null) ? (int)$scores['S1'] : null,
        'S2' => is_numeric($scores['S2'] ?? null) ? (int)$scores['S2'] : null,
        'S3' => is_numeric($scores['S3'] ?? null) ? (int)$scores['S3'] : null,
        'S4' => is_numeric($scores['S4'] ?? null) ? (int)$scores['S4'] : null,
    ],
    'ip'           => $_SERVER['REMOTE_ADDR'] ?? '',
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

@file_put_contents($pdfDir . '/submissions.jsonl', $auditLine . "\n", FILE_APPEND | LOCK_EX);

style_log('INFO', 'pdf saved', ['filename' => $filename, 'size' => $file['size'], 'dir' => $pdfDir]);

// Response intentionally minimal — no server-side path is leaked.
json_response(200, [
    'success'  => true,
    'message'  => 'PDF saved',
    'filename' => $filename,
]);
