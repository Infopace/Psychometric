<?php
// api/score.php — Conflict Handling Intention Assessment
// Validates answers, runs scoring server-side, returns totals/rows/primary.

require __DIR__ . '/_common.php';
require_post();

$body = read_json_body();
verify_token_or_403((string)($body['token'] ?? ''));
rate_limit('score', 30);

$answers = $body['answers'] ?? null;
if (!is_array($answers)) {
    json_response(400, ['status' => 'error', 'message' => 'No answers received.']);
}

// Coerce each answer to an int in 0..5 (0 = unanswered). Defensive against
// missing keys or out-of-range values.
$clean = [];
for ($i = 1; $i <= 15; $i++) {
    $v = isset($answers["q{$i}"]) ? (int)$answers["q{$i}"] : 0;
    if ($v < 0 || $v > 5) $v = 0;
    $clean["q{$i}"] = $v;
}
$answers = $clean;

 $mapping = [
    "Competing"      => [1, 5, 7],
    "Collaborating"  => [4, 9, 12],
    "Avoiding"       => [6, 10, 15],
    "Accommodating"  => [3, 11, 14],
    "Compromising"   => [2, 8, 13]
];

// 3. Calculate Totals & Build Rows
 $totals = [];
 $rows   = [[], [], []]; // 3 rows x 5 categories

 $categories = array_keys($mapping);

foreach ($categories as $catIndex => $cat) {
    $totals[$cat] = 0;
    foreach ($mapping[$cat] as $rowIndex => $qNum) {
        $val = isset($answers["q{$qNum}"]) ? (int)$answers["q{$qNum}"] : 0;
        $totals[$cat] += $val;
        $rows[$rowIndex][$catIndex] = $val;
    }
}

// 4. Determine Primary Style
 $maxScore = max(array_values($totals));
 $primaryStyles = array_keys(array_filter($totals, function($v) use ($maxScore) {
    return $v === $maxScore;
}));

if (count($primaryStyles) === 1) {
    $primaryText = "Primary Conflict-Handling Intention: " . $primaryStyles[0];
} else {
    $primaryText = "Balanced Conflict-Handling Style: " . implode(" & ", $primaryStyles);
}


// Return Result
json_response(200, [
    'status'      => 'success',
    'totals'      => $totals,
    'rows'        => $rows,
    'primaryText' => $primaryText,
]);
