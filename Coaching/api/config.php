<?php
// api/config.php — Coaching: Telling vs Coaching
//
// Two responsibilities:
//   1. Issue a session-bound token (replaces the leaked shared secret).
//   2. Serve the puzzle positions, case study metadata, and timer config.
//
// Called once on page load, then again after the user submits the form to
// refresh the token (so refresh-mid-test resumption still has a valid token).

require __DIR__ . '/_common.php';
require_post();

$body  = read_json_body();
$bootstrap = !empty($body['bootstrap']);   // First call from the form submit;
                                            // no prior token expected.

// On bootstrap we always issue a fresh token. On subsequent calls we verify
// the existing token first, then re-issue (rotation).
if (!$bootstrap) {
    $provided = (string)($body['token'] ?? '');
    verify_token_or_403($provided);
}

$token = issue_token();
rate_limit('config', 30); // 30 config fetches per hour per session is plenty

// ── Number positions on the board (% left, % top) ─────────────────────────────
// NOTE (DR-M7 acknowledged, not fixed by design): positions are fixed across
// sessions. This is a methodology decision — randomising would invalidate
// retest comparisons. Documented here so future devs understand.
$positions = [
    [11,13],[55,28],[31,32],[67,40],[39,23],[89,15],[9,44],[50,72],[27,88],[74,88],
    [18,60],[72,52],[9,25],[55,34],[41,16],[63,11],[17,27],[51,40],[26,58],[50,80],
    [12,88],[48,56],[18,46],[62,64],[40,40],[72,26],[18,18],[56,18],[25,36],[87,34],
    [33,46],[62,75],[22,76],[88,58],[10,53],[69,48],[8,40],[46,34],[29,11],[73,16],
    [44,31],[88,42],[27,51],[57,62],[34,76],[53,48],[8,76],[44,92],[33,40],[72,32],
    [23,20],[88,24],[21,11],[86,10],[46,46],[87,88],[36,62],[78,76],[33,88],[66,88],
];

$cases = [
    1 => 'Miguel',
    2 => 'Sally',
    3 => 'Susan',
    4 => 'Wei-Ling',
    5 => 'Joe',
];

$config = [
    'total_numbers' => 60,
    'timer_seconds' => 900,   // 15 minutes
    'phases'        => 2,
];

json_response(200, [
    'success'   => true,
    'token'     => $token,
    'positions' => $positions,
    'cases'     => $cases,
    'config'    => $config,
]);
