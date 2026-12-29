<?php
// api/_common.php — Shared helpers for the Coaching: Telling vs Coaching API.
//
// Replaces the previous hardcoded shared-secret approach (DR-C1) with a
// per-session token issued on demand from config.php. The token is bound to
// PHP's native session cookie, so a leaked token alone is not enough to
// forge requests — the request must also carry the matching session cookie.
//
// All endpoints include this file at the top.

declare(strict_types=1);

// ── Session hardening ─────────────────────────────────────────────────────────
// session_set_cookie_params must come before session_start.
if (session_status() === PHP_SESSION_NONE) {
    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
           || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    session_set_cookie_params([
        'lifetime' => 0,
        'path'     => '/',
        'secure'   => $secure,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_name('COACH_SID');
    session_start();
}

// ── Origin lock (DR-H5) ──────────────────────────────────────────────────────
// Pin CORS to the production origin. Override via environment if you need to
// run multiple environments (staging, dev) from one codebase.
// SiteGround tip: set this in php.ini or .htaccess via `SetEnv COACH_ORIGIN`.
$allowedOrigin = getenv('COACH_ORIGIN') ?: 'https://coaching.infopaceindia.co.in';
$reqOrigin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($reqOrigin === $allowedOrigin) {
    header('Access-Control-Allow-Origin: ' . $allowedOrigin);
    header('Vary: Origin');
    header('Access-Control-Allow-Credentials: true');
}
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-Requested-With, X-Coach-Token');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: strict-origin-when-cross-origin');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }

function json_response(int $status, array $payload): void {
    header('Content-Type: application/json; charset=utf-8');
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function require_post(): void {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        json_response(405, ['error' => 'Method not allowed']);
    }
}

// ── Token issue & verify ─────────────────────────────────────────────────────
// Tokens are random 32-byte hex strings, stored server-side in the session,
// and time-limited. issue_token() also lets us add CSRF-style protection:
// the token is delivered in the JSON body of config.php and replayed on
// subsequent calls. Without the session cookie, the token is useless.

const COACH_TOKEN_TTL_SECS = 3600; // 1 hour — enough for a full assessment

function issue_token(): string {
    $token = bin2hex(random_bytes(32));
    $_SESSION['coach_token']        = $token;
    $_SESSION['coach_token_issued'] = time();
    return $token;
}

function verify_token_or_403(string $provided): void {
    $stored = $_SESSION['coach_token']        ?? '';
    $issued = $_SESSION['coach_token_issued'] ?? 0;
    if ($stored === '' || !hash_equals($stored, $provided)) {
        json_response(403, ['error' => 'Forbidden — invalid or missing session token']);
    }
    if (time() - $issued > COACH_TOKEN_TTL_SECS) {
        json_response(403, ['error' => 'Session expired. Please refresh and start again.']);
    }
}

// ── Body parsing ─────────────────────────────────────────────────────────────
function read_json_body(): array {
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') return [];
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

// ── Sanitisation (DR-M1, DR-M3) ──────────────────────────────────────────────
// Strip control chars and cap length. We deliberately do NOT use
// htmlspecialchars here, because the output sink is a PDF (jsPDF.text),
// not HTML — and entity-encoding would render &quot; as literal text in the
// PDF (the DR-M3 bug). For HTML output (admin UIs etc.) escape at render time.
//
// Accepts mixed input (not just string) — protects against attackers passing
// arrays/objects in JSON. With strict_types=1, a typed `?string $s` would
// throw a TypeError on such inputs and crash the request.
function clean_text($s, int $maxLen = 2000): string {
    if ($s === null) return '';
    if (!is_scalar($s)) return '';   // arrays, objects → empty
    $s = (string)$s;
    // Normalise newlines, strip control chars (except \n, \t).
    $s = str_replace(["\r\n", "\r"], "\n", $s);
    $s = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $s) ?? '';
    $s = trim($s);
    if (function_exists('mb_substr')) {
        if (mb_strlen($s, 'UTF-8') > $maxLen) {
            $s = mb_substr($s, 0, $maxLen, 'UTF-8');
        }
    } else {
        if (strlen($s) > $maxLen) $s = substr($s, 0, $maxLen);
    }
    return $s;
}

// ── Rate limiting (DR-H stopgap; replace with proper layer at scale) ────────
// Simple per-session counter. Resets each new session.
function rate_limit(string $bucket, int $maxPerHour): void {
    $key = 'rl_' . $bucket;
    $now = time();
    $window = $_SESSION[$key] ?? ['count' => 0, 'start' => $now];
    if ($now - $window['start'] > 3600) {
        $window = ['count' => 0, 'start' => $now];
    }
    $window['count']++;
    $_SESSION[$key] = $window;
    if ($window['count'] > $maxPerHour) {
        json_response(429, ['error' => 'Too many requests. Please try again later.']);
    }
}

// ── Logging ──────────────────────────────────────────────────────────────────
function coach_log(string $level, string $msg, array $ctx = []): void {
    $line = sprintf(
        "[%s] [%s] %s %s",
        date('c'),
        $level,
        $msg,
        $ctx ? json_encode($ctx, JSON_UNESCAPED_SLASHES) : ''
    );
    error_log($line);
}
