<?php
// api/score.php — Coaching: Telling vs Coaching
//
// Receives phase timing data and case study selections from the client,
// validates them, computes formatted scores, and returns a score summary.
// Called by the client just before PDF generation.

require __DIR__ . '/_common.php';
require_post();
rate_limit('score', 20);

$body = read_json_body();
verify_token_or_403((string)($body['token'] ?? ''));

// ── Helpers ───────────────────────────────────────────────────────────────────
function fmtTime(int $secs): string {
    $secs = max(0, $secs);
    return intdiv($secs, 60) . ':' . str_pad((string)($secs % 60), 2, '0', STR_PAD_LEFT);
}

// ── Valid case study choices ──────────────────────────────────────────────────
$validChoices = ['c', 's', 'b'];

$caseNames = [
    1 => 'Miguel',
    2 => 'Sally',
    3 => 'Susan',
    4 => 'Wei-Ling',
    5 => 'Joe',
];

// ── Parse inputs ──────────────────────────────────────────────────────────────
//
// IMPORTANT NAMING NOTE (was DR-L5):
// phaseN_start / phaseN_end are NOT timestamps. They are the value of the
// countdown timer (`remainingSecs`) captured at phase start / end.
// remainingSecs counts DOWN from 900, so:
//   elapsed = start - end   (e.g. 900 - 600 = 300 sec elapsed)
//
// We tolerate missing values for either field and report elapsed = 0, but
// we ALSO record a flag so the report can warn the operator that a phase
// did not complete normally (e.g. the timer expired or the user skipped).

function parseTimerVal($v): ?int {
    if ($v === null) return null;
    if (!is_int($v) && !is_float($v) && !ctype_digit((string)$v)) return null;
    $i = (int)$v;
    if ($i < 0 || $i > 86400) return null;  // sanity clamp
    return $i;
}

$phase1Start = parseTimerVal($body['phase1_start'] ?? null);
$phase1End   = parseTimerVal($body['phase1_end']   ?? null);
$phase2Start = parseTimerVal($body['phase2_start'] ?? null);
$phase2End   = parseTimerVal($body['phase2_end']   ?? null);

// Client tells us whether the user finished all 60 numbers in each phase.
// If they didn't (timer expired, user skipped via the "Phase 2 →" button),
// we treat the phase as incomplete and elapsed time as not meaningful.
$phase1Completed = !empty($body['phase1_completed']);
$phase2Completed = !empty($body['phase2_completed']);

$rawCases    = is_array($body['cases']    ?? null) ? $body['cases']    : [];
$rawLearning = is_array($body['learning'] ?? null) ? $body['learning'] : [];

// ── Compute phase elapsed times ───────────────────────────────────────────────
function elapsed(?int $start, ?int $end, bool $completed): array {
    if ($start === null || $end === null || !$completed) {
        return ['secs' => 0, 'complete' => false];
    }
    $secs = $start - $end;
    if ($secs < 0) $secs = 0;     // defensive clamp; should never happen
    return ['secs' => $secs, 'complete' => true];
}

$p1 = elapsed($phase1Start, $phase1End, $phase1Completed);
$p2 = elapsed($phase2Start, $phase2End, $phase2Completed);

$phase1Secs = $p1['secs'];
$phase2Secs = $p2['secs'];

// Coaching effect: positive = coaching was faster, negative = telling was faster
$diffSecs = $phase1Secs - $phase2Secs;

// If either phase did not complete naturally, "faster" is meaningless.
if (!$p1['complete'] || !$p2['complete']) {
    $fasterPhase = 'incomplete';
} else {
    // Comparable band — differences under 10% of phase 1 elapsed are not
    // meaningful. Methodology improvement called out in audit Section 4.
    $band = max(10, (int)round($phase1Secs * 0.10));
    if (abs($diffSecs) <= $band || ($phase1Secs === 0 && $phase2Secs === 0)) {
        $fasterPhase = 'comparable';
    } else {
        $fasterPhase = $diffSecs > 0 ? 'coaching' : 'telling';
    }
}

// ── Validate case study selections ───────────────────────────────────────────
$caseSummary = [];
$errors      = [];

for ($i = 1; $i <= 5; $i++) {
    $entry  = $rawCases[$i] ?? $rawCases[(string)$i] ?? null;
    if (!is_array($entry)) {
        $errors[] = "Case $i: missing or malformed entry.";
        continue;
    }
    $choice = $entry['choice'] ?? null;
    $just   = clean_text($entry['justification'] ?? '', 2000);

    if (!in_array($choice, $validChoices, true)) {
        $errors[] = "Case $i: invalid or missing choice.";
        continue;
    }
    if ($just === '') {
        $errors[] = "Case $i: justification is required.";
        continue;
    }

    $label = $choice === 'c' ? 'Coaching'
           : ($choice === 's' ? 'Counseling' : 'Both');

    $caseSummary[$i] = [
        'name'          => $caseNames[$i],
        'choice'        => $choice,
        'label'         => $label,
        'justification' => $just,
    ];
}

if (!empty($errors)) {
    coach_log('WARN', 'score validation failed', ['details' => $errors]);
    json_response(422, ['error' => 'Validation failed', 'details' => $errors]);
}

// ── Parse learning responses (cap per-entry length) ──────────────────────────
function cleanArr(array $arr): array {
    return array_values(array_map(fn($v) => clean_text(is_string($v) ? $v : '', 2000), $arr));
}

$learning = [
    'lp' => cleanArr(is_array($rawLearning['lp'] ?? null) ? $rawLearning['lp'] : []),
    'kd' => cleanArr(is_array($rawLearning['kd'] ?? null) ? $rawLearning['kd'] : []),
    'sd' => cleanArr(is_array($rawLearning['sd'] ?? null) ? $rawLearning['sd'] : []),
];

// ── Return computed score summary ─────────────────────────────────────────────
json_response(200, [
    'success'        => true,
    'phase1_time'    => fmtTime($phase1Secs),
    'phase2_time'    => fmtTime($phase2Secs),
    'phase1_secs'    => $phase1Secs,
    'phase2_secs'    => $phase2Secs,
    'phase1_complete'=> $p1['complete'],
    'phase2_complete'=> $p2['complete'],
    'diff_secs'      => $diffSecs,
    'faster_phase'   => $fasterPhase,
    'cases'          => $caseSummary,
    'learning'       => $learning,
]);
