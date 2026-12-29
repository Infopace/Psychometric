<?php
// api/score.php — Influencing Tactics Assessment
// Validates Column I + II answers (33 each), computes per-group totals and the
// feedback HTML server-side. Scoring config never reaches the browser.

require __DIR__ . '/_common.php';
require_post();

$body = read_json_body();
verify_token_or_403((string)($body['token'] ?? ''));
rate_limit('score', 30);

if (!isset($body['answersI']) || !isset($body['answersII']) || !is_array($body['answersI']) || !is_array($body['answersII'])) {
    json_response(400, ["status" => "error", "message" => "Missing answersI or answersII."]);
}

// Coerce to 33 ints each, clamped to 0..5 (0 = unanswered).
function clean_answers($arr) {
    $out = [];
    for ($i = 0; $i < 33; $i++) {
        $v = isset($arr[$i]) && is_numeric($arr[$i]) ? (int)$arr[$i] : 0;
        if ($v < 0 || $v > 5) $v = 0;
        $out[$i] = $v;
    }
    return $out;
}
$answersI  = clean_answers($body['answersI']);
$answersII = clean_answers($body['answersII']);

$groups = [
    "Friendliness"    => [2,6,12,16,20,22],
    "Bargaining"      => [5,10,19,27,30],
    "Reason"          => [3,18,23,31],
    "Assertiveness"   => [4,9,17,21,28,32,33],
    "Sanctions"       => [7,13,15,25,29],
    "HigherAuthority" => [8,11,14,26],
    "Coalition"       => [1,24]
];

$groupOrder = ["Friendliness","Bargaining","Reason","Assertiveness","Sanctions","HigherAuthority","Coalition"];

// ── 3. COMPUTE TOTALS ─────────────────────────────────────────────────
function calcTotals($answers, $groups, $groupOrder) {
    $out = [];
    foreach ($groupOrder as $g) {
        $sum = 0;
        foreach ($groups[$g] as $qnum) {
            $v = isset($answers[$qnum - 1]) && is_numeric($answers[$qnum - 1]) ? (int)$answers[$qnum - 1] : 0;
            $sum += $v;
        }
        $out[$g] = ["sum" => $sum, "max" => count($groups[$g]) * 5];
    }
    return $out;
}

$tI  = calcTotals($answersI,  $groups, $groupOrder);
$tII = calcTotals($answersII, $groups, $groupOrder);

// ── 4. FEEDBACK HELPERS ───────────────────────────────────────────────
function getHighestTactic($totals, $groupOrder) {
    $best = ["name" => "", "score" => 0];
    foreach ($groupOrder as $g) {
        if ($totals[$g]["sum"] > $best["score"])
            $best = ["name" => $g, "score" => $totals[$g]["sum"]];
    }
    return $best;
}

function getLowestTactic($totals, $groupOrder) {
    $worst = ["name" => "", "score" => PHP_INT_MAX];
    foreach ($groupOrder as $g) {
        if ($totals[$g]["sum"] < $worst["score"] && $totals[$g]["sum"] > 0)
            $worst = ["name" => $g, "score" => $totals[$g]["sum"]];
    }
    return $worst;
}

function calcFlexibility($totals) {
    $scores = array_filter(array_map(fn($t) => $t["sum"], $totals), fn($s) => $s > 0);
    if (empty($scores)) return 0;
    $max    = max($scores);
    $avg    = array_sum($scores) / count($scores);
    $stdDev = sqrt(array_sum(array_map(fn($s) => pow($s - $avg, 2), $scores)) / count($scores));
    return min(100, round(($stdDev / $max) * 100));
}

// ── 5. BUILD FEEDBACK HTML (identical wording to original JS) ─────────
$highestI  = getHighestTactic($tI,  $groupOrder);
$highestII = getHighestTactic($tII, $groupOrder);
$lowestI   = getLowestTactic($tI,  $groupOrder);
$lowestII  = getLowestTactic($tII, $groupOrder);
$flexI     = calcFlexibility($tI);
$flexII    = calcFlexibility($tII);

$maxII         = $highestII["score"] > 0 ? $tII[$highestII["name"]]["max"] : 25;
$flexDescI     = $flexI  > 70 ? "highly flexible"  : ($flexI  > 40 ? "moderately flexible" : "relatively rigid");
$flexDescII    = $flexII > 70 ? "highly flexible"  : ($flexII > 40 ? "moderately flexible" : "relatively rigid");
$persistDesc   = $highestII["score"] > 15 ? "shows strong persistence" : "may benefit from more consistency";
$flexAdvice    = ($flexI < 50 || $flexII < 50)
    ? "Consider expanding your range of tactics to become more adaptable in different situations."
    : "Your adaptability across different influencing styles is a strength.";

$feedbackHTML = '
<div class="feedback-container">
  <div class="feedback-title">Your Influencing Style: Personalized Feedback</div>

  <div class="feedback-section">
    <div class="feedback-section-title">Your Primary Influencing Approach</div>
    <div class="feedback-text">Based on your responses, your most frequently used tactic when first attempting to influence colleagues is <span class="tactic-highlight">' . $highestI["name"] . '</span>. When faced with resistance, you tend to rely on <span class="tactic-highlight">' . $highestII["name"] . '</span>.</div>
  </div>

  <div class="feedback-section">
    <div class="feedback-section-title">How You Handle Resistance</div>
    <div class="feedback-text">When colleagues resist your initial attempts, you typically shift to <span class="tactic-highlight">' . $highestII["name"] . '</span> tactics. This approach ' . $persistDesc . '. Your resistance handling score is ' . $highestII["score"] . ' out of a possible ' . $maxII . '.</div>
  </div>

  <div class="feedback-section">
    <div class="feedback-section-title">Development Opportunities</div>
    <div class="feedback-text">Your least utilized influencing tactic is <span class="tactic-highlight">' . $lowestI["name"] . '</span> (' . $lowestI["score"] . ' points). Consider developing this approach to expand your influencing toolkit. Additionally, your <span class="tactic-highlight">' . $lowestII["name"] . '</span> tactic when facing resistance (' . $lowestII["score"] . ' points) could be strengthened for more effective outcomes.</div>
  </div>

  <div class="feedback-section">
    <div class="feedback-section-title">Influencing Flexibility</div>
    <div class="feedback-text">Your flexibility score is ' . $flexI . '% for initial approaches and ' . $flexII . '% for resistance handling. This indicates you are ' . $flexDescI . ' in your initial influencing attempts and ' . $flexDescII . ' when facing resistance. ' . $flexAdvice . '</div>
  </div>
</div>';

// ── 6. TOTALS for scoring key display (JS uses these to fill value-boxes) ─
// Returns per-group sum keyed by group name for both columns
$totalsI  = [];
$totalsII = [];
foreach ($groupOrder as $g) {
    $totalsI[$g]  = $tI[$g]["sum"];
    $totalsII[$g] = $tII[$g]["sum"];
}

// ── 7. RESPOND ────────────────────────────────────────────────────────
json_response(200, [
    "status"       => "success",
    "totalsI"      => $totalsI,
    "totalsII"     => $totalsII,
    "feedbackHTML" => $feedbackHTML,
]);
