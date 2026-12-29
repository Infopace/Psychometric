<?php
// api/_common.php — Shared helpers for the My Selling Style assessment.
//
// Replaces the previous no-auth / wildcard-CORS approach. Per-session tokens
// are issued by questions.php and required by score.php and save_pdf.php.

declare(strict_types=1);

// ── Safe error handling ───────────────────────────────────────────────────────
// The original set_error_handler echoed full file paths + line numbers to the
// client (information disclosure). We log details server-side and return a
// generic message to the browser.
set_error_handler(function ($errno, $errstr, $errfile, $errline) {
    error_log("[PHP $errno] $errstr in $errfile:$errline");
    if (!headers_sent()) {
        header('Content-Type: application/json');
        http_response_code(500);
    }
    echo json_encode(['status' => 'error', 'message' => 'A server error occurred.']);
    exit;
});
set_exception_handler(function ($e) {
    error_log('[PHP Exception] ' . $e->getMessage());
    if (!headers_sent()) {
        header('Content-Type: application/json');
        http_response_code(500);
    }
    echo json_encode(['status' => 'error', 'message' => 'A server error occurred.']);
    exit;
});

// ── Session hardening ─────────────────────────────────────────────────────────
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
    session_name('SELLING_SID');
    session_start();
}

// ── Origin lock ──────────────────────────────────────────────────────────────
$allowedOrigin = getenv('SELLING_ORIGIN') ?: 'https://selling.infopaceindia.co.in';
$reqOrigin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($reqOrigin === $allowedOrigin) {
    header('Access-Control-Allow-Origin: ' . $allowedOrigin);
    header('Vary: Origin');
    header('Access-Control-Allow-Credentials: true');
}
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-Requested-With');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: strict-origin-when-cross-origin');

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') { http_response_code(204); exit; }

function json_response(int $status, array $payload): void {
    if (!headers_sent()) {
        header('Content-Type: application/json; charset=utf-8');
        http_response_code($status);
    }
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function require_post(): void {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        json_response(405, ['status' => 'error', 'message' => 'Method not allowed']);
    }
}

// ── Token issue & verify ─────────────────────────────────────────────────────
const SELLING_TOKEN_TTL_SECS = 3600;

function issue_token(): string {
    $token = bin2hex(random_bytes(32));
    $_SESSION['selling_token']        = $token;
    $_SESSION['selling_token_issued'] = time();
    return $token;
}

function verify_token_or_403(string $provided): void {
    $stored = $_SESSION['selling_token']        ?? '';
    $issued = $_SESSION['selling_token_issued'] ?? 0;
    if ($stored === '' || !hash_equals($stored, $provided)) {
        json_response(403, ['status' => 'error', 'message' => 'Forbidden — invalid or missing session token']);
    }
    if (time() - $issued > SELLING_TOKEN_TTL_SECS) {
        json_response(403, ['status' => 'error', 'message' => 'Session expired. Please refresh and start again.']);
    }
}

// ── Body parsing ─────────────────────────────────────────────────────────────
function read_json_body(): array {
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') return [];
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

// ── Sanitisation (mixed-input safe) ───────────────────────────────────────────
function clean_text($s, int $maxLen = 2000): string {
    if ($s === null) return '';
    if (!is_scalar($s)) return '';
    $s = (string)$s;
    $s = str_replace(["\r\n", "\r"], "\n", $s);
    $s = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $s) ?? '';
    $s = trim($s);
    if (function_exists('mb_substr')) {
        if (mb_strlen($s, 'UTF-8') > $maxLen) $s = mb_substr($s, 0, $maxLen, 'UTF-8');
    } else {
        if (strlen($s) > $maxLen) $s = substr($s, 0, $maxLen);
    }
    return $s;
}

// ── Rate limiting (per-session) ──────────────────────────────────────────────
function rate_limit(string $bucket, int $maxPerHour): void {
    $key = 'rl_' . $bucket;
    $now = time();
    $window = $_SESSION[$key] ?? ['count' => 0, 'start' => $now];
    if ($now - $window['start'] > 3600) $window = ['count' => 0, 'start' => $now];
    $window['count']++;
    $_SESSION[$key] = $window;
    if ($window['count'] > $maxPerHour) {
        json_response(429, ['status' => 'error', 'message' => 'Too many requests. Please try again later.']);
    }
}

// ── Logging ──────────────────────────────────────────────────────────────────
function selling_log(string $level, string $msg, array $ctx = []): void {
    error_log(sprintf('[%s] [%s] %s %s', date('c'), $level, $msg,
        $ctx ? json_encode($ctx, JSON_UNESCAPED_SLASHES) : ''));
}

// ── Shared assessment data (single source of truth) ───────────────────────────
// Both questions.php and score.php include this so the scoreKey can never drift
// between the two files (the original duplicated it).
function selling_score_key(): array {
    return [
        ["A"=>"AD", "B"=>"ADV","C"=>"SA", "D"=>"AM"],
        ["A"=>"AM", "B"=>"SA", "C"=>"AD", "D"=>"ADV"],
        ["A"=>"AM", "B"=>"ADV","C"=>"AD", "D"=>"SA"],
        ["A"=>"ADV","B"=>"AM", "C"=>"AD", "D"=>"SA"],
        ["A"=>"AM", "B"=>"AD", "C"=>"SA", "D"=>"ADV"],
        ["A"=>"AM", "B"=>"SA", "C"=>"ADV","D"=>"AD"],
        ["A"=>"ADV","B"=>"SA", "C"=>"AD", "D"=>"AM"],
        ["A"=>"SA", "B"=>"ADV","C"=>"AD", "D"=>"AM"],
        ["A"=>"AD", "B"=>"AM", "C"=>"SA", "D"=>"ADV"],
        ["A"=>"AM", "B"=>"ADV","C"=>"AD", "D"=>"SA"],
        ["A"=>"AD", "B"=>"SA", "C"=>"ADV","D"=>"AM"],
        ["A"=>"AD", "B"=>"SA", "C"=>"AM", "D"=>"ADV"]
    ];
}

function selling_styles(): array {
    return [
        "AM"  => [
            "name"=>"The Assertive Closer","short"=>"Assertive","cls"=>"am","color"=>"#FF6B6B",
            "desc"=>"Bold, direct, and driven by results. You don't leave a meeting without attempting to close.",
            "traits"=>["Bold Closer","Results-Driven","High Urgency"],
            "tips"=>["Practise active listening.","Read subtle signals.","Invest in discovery questions.","Experiment with 'soft close' techniques.","Develop patience for long cycles."]
        ],
        "AD"  => [
            "name"=>"The Adaptive Diplomat","short"=>"Adaptive","cls"=>"ad","color"=>"#74B9FF",
            "desc"=>"You read rooms exceptionally well and adapt your approach to match the buyer's context.",
            "traits"=>["Context Reader","Politically Savvy","Creative"],
            "tips"=>["Avoid over-adapting.","Set personal boundaries.","Build consensus.","Strengthen closing instincts.","Document your wins."]
        ],
        "ADV" => [
            "name"=>"The Trusted Advisor","short"=>"Advisory","cls"=>"adv","color"=>"#55EFC4",
            "desc"=>"Clients see you as a partner, not a vendor. You invest time diagnosing real needs.",
            "traits"=>["Diagnostician","Long-term Builder","Expert Communicator"],
            "tips"=>["Set clear timelines.","Create urgency.","Balance discovery with decisiveness.","Present confidently.","Ask for referrals."]
        ],
        "SA"  => [
            "name"=>"The Sympathetic Partner","short"=>"Sympathetic","cls"=>"sa","color"=>"#A29BFE",
            "desc"=>"You lead with genuine care. Your warmth and deep listening create loyal relationships.",
            "traits"=>["Nurturer","Patient Listener","Empathy Leader"],
            "tips"=>["Transition to business naturally.","Ask for the order decisively.","Set internal deadlines.","Develop a signature close.","Uncover referrals proactively."]
        ]
    ];
}
