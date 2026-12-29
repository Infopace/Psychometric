<?php
// api/save_pdf.php — Coaching: Telling vs Coaching
//
// Receives the final PDF binary via multipart/form-data plus a JSON metadata
// field. Saves the PDF to the storage directory (which should be OUTSIDE the
// web root — see README-DEPLOY.md and pdfs/.htaccess for the access lockdown).
//
// Token is sent as a POST field (not a header) — required when using FormData.

require __DIR__ . '/_common.php';
require_post();
rate_limit('save_pdf', 10); // 10 uploads/hour per session is generous

$token = (string)($_POST['token'] ?? '');
verify_token_or_403($token);

// ── Validate uploaded file ────────────────────────────────────────────────────
if (empty($_FILES['pdf']) || !is_array($_FILES['pdf'])) {
    json_response(400, ['error' => 'No PDF file provided']);
}
$file = $_FILES['pdf'];
if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
    coach_log('WARN', 'upload error', ['code' => $file['error'] ?? null]);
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

// PDF magic bytes (%PDF-) and confirm via finfo for stronger mime check.
$fh = @fopen($file['tmp_name'], 'rb');
if (!$fh) json_response(500, ['error' => 'Could not read upload']);
$sig = fread($fh, 5);
fclose($fh);
if (strpos($sig, '%PDF-') !== 0) {
    json_response(400, ['error' => 'Invalid file type (not a PDF)']);
}
if (function_exists('finfo_open')) {
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    if ($finfo) {
        $mime = finfo_file($finfo, $file['tmp_name']);
        finfo_close($finfo);
        if ($mime !== 'application/pdf') {
            json_response(400, ['error' => 'Invalid file type (mime: ' . $mime . ')']);
        }
    }
}

// ── Parse metadata, sanitise PII fields server-side (DR-M1) ──────────────────
$metaRaw = $_POST['meta'] ?? '{}';
$meta = json_decode($metaRaw, true) ?: [];

$cleanName = clean_text((string)($meta['name'] ?? 'unknown'), 100);
$nameSlug = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $cleanName);
$nameSlug = substr($nameSlug ?: 'unknown', 0, 50); // cap filename component

// Collision-proof filename (DR-H4): timestamp + random suffix.
$submittedAt = date('Ymd_His');
$rand        = bin2hex(random_bytes(4));
$filename    = "COACH_{$nameSlug}_{$submittedAt}_{$rand}.pdf";

// ── Resolve storage path ─────────────────────────────────────────────────────
//
// One location only: coaching-data/pdfs/, sitting one level above the web root.
// We deliberately do NOT fall back to a location inside the web root if this
// fails — silently dropping files in a less-secure location is worse than
// refusing to save and surfacing a clear error.
//
// Override via the COACH_PDF_DIR env var if you need to point somewhere else
// (e.g. SiteGround custom paths, networked storage).
$pdfDir = getenv('COACH_PDF_DIR') ?: '';
if ($pdfDir === '') {
    // Default: one directory above the web root, sibling to public_html.
    // realpath(__DIR__ . '/../..') gives the parent of the coaching/ folder.
    // Guard against realpath() returning false — that would give us a
    // dangerous root-relative path like '/coaching-data/pdfs'.
    $parent = realpath(__DIR__ . '/../..');
    if ($parent === false) {
        coach_log('ERROR', 'realpath failed for parent dir', ['dir' => __DIR__]);
        json_response(500, [
            'error' => 'Storage is not configured correctly. Please contact the site administrator.',
        ]);
    }
    $pdfDir = $parent . DIRECTORY_SEPARATOR . 'coaching-data' . DIRECTORY_SEPARATOR . 'pdfs';
}

// Create the directory if it doesn't exist yet (first run).
if (!is_dir($pdfDir)) {
    if (!@mkdir($pdfDir, 0750, true)) {
        coach_log('ERROR', 'pdf dir create failed', ['dir' => $pdfDir]);
        json_response(500, [
            'error'  => 'Storage is not configured correctly. Please contact the site administrator.',
        ]);
    }
}

if (!is_writable($pdfDir)) {
    coach_log('ERROR', 'pdf dir not writable', ['dir' => $pdfDir]);
    json_response(500, [
        'error' => 'Storage is not configured correctly. Please contact the site administrator.',
    ]);
}

$destPath = $pdfDir . '/' . $filename;
if (!move_uploaded_file($file['tmp_name'], $destPath)) {
    coach_log('ERROR', 'move_uploaded_file failed', ['dest' => $destPath]);
    json_response(500, ['error' => 'Failed to save PDF']);
}
@chmod($destPath, 0640);

// ── Persist a small metadata sidecar (JSONL append) for audit/recovery ───────
// One line per upload. Useful when there's no DB but you still need to answer
// "who submitted when". Lives next to the PDFs.
$auditLine = json_encode([
    'ts'            => date('c'),
    'filename'      => $filename,
    'size'          => $file['size'],
    'name'          => $cleanName,
    'phone'         => clean_text((string)($meta['phone']        ?? ''), 30),
    'email'         => clean_text((string)($meta['email']        ?? ''), 200),
    'company'       => clean_text((string)($meta['company']      ?? ''), 200),
    'designation'   => clean_text((string)($meta['designation']  ?? ''), 200),
    'phase1_time'   => clean_text((string)($meta['phase1_time']  ?? ''), 10),
    'phase2_time'   => clean_text((string)($meta['phase2_time']  ?? ''), 10),
    'faster_phase'  => clean_text((string)($meta['faster_phase'] ?? ''), 20),
    'ip'            => $_SERVER['REMOTE_ADDR'] ?? '',
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

@file_put_contents($pdfDir . '/submissions.jsonl', $auditLine . "\n", FILE_APPEND | LOCK_EX);

coach_log('INFO', 'pdf saved', ['filename' => $filename, 'size' => $file['size'], 'dir' => $pdfDir]);

// Response intentionally minimal — no server-side path is leaked. Operators
// who need to know where files landed can check the server log (coach_log
// above writes the full directory there).
json_response(200, [
    'success'  => true,
    'message'  => 'PDF saved',
    'filename' => $filename,
]);
