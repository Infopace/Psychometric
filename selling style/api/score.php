<?php
// api/score.php — My Selling Style assessment
// Receives 12 answers via JSON POST, computes scores using the server-only
// scoreKey, returns sorted scores + dominant style + style metadata.

require __DIR__ . '/_common.php';
require_post();

$body = read_json_body();
verify_token_or_403((string)($body['token'] ?? ''));
rate_limit('score', 30);

if (!isset($body['answers']) || !is_array($body['answers'])) {
    json_response(400, ['status' => 'error', 'message' => 'Missing answers array.']);
}

$scoreKey = selling_score_key();
$styles   = selling_styles();
$answers  = $body['answers'];

// Validate: at most 12 answers, each null or one of A-D.
$scores = ["AM"=>0,"AD"=>0,"ADV"=>0,"SA"=>0];
$validLetters = ['A','B','C','D'];
foreach ($answers as $i => $ans) {
    if (!is_int($i) || $i < 0 || $i >= count($scoreKey)) continue;
    if ($ans === null) continue;
    if (!is_string($ans) || !in_array($ans, $validLetters, true)) continue;
    if (isset($scoreKey[$i][$ans])) {
        $scores[$scoreKey[$i][$ans]]++;
    }
}

arsort($scores);
$sorted = [];
foreach ($scores as $key => $val) $sorted[] = [$key, $val];

$topKey  = $sorted[0][0];
$topInfo = $styles[$topKey];

json_response(200, [
    "status"  => "success",
    "scores"  => $scores,
    "sorted"  => $sorted,
    "topKey"  => $topKey,
    "topInfo" => $topInfo,
    "styles"  => $styles,
]);
