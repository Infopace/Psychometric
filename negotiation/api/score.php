<?php
// api/score.php — Negotiation Style Assessment
// Validates 12 answers (situationId → A/B/C/D), runs DOOR-worksheet scoring
// server-side, returns scores + tables + summary/tips HTML. Config never
// reaches the browser.

require __DIR__ . '/_common.php';
require_post();

$body = read_json_body();
verify_token_or_403((string)($body['token'] ?? ''));
rate_limit('score', 30);

if (!isset($body['answers']) || !is_array($body['answers'])) {
    json_response(400, ["status" => "error", "message" => "Missing answers object."]);
}

// Coerce to 12 entries, each null or one of A-D (defensive).
$validLetters = ['A','B','C','D'];
$answers = [];
for ($id = 1; $id <= 12; $id++) {
    $v = $body['answers'][(string)$id] ?? $body['answers'][$id] ?? null;
    if (is_string($v)) {
        $v = strtoupper(trim($v));
        $answers[$id] = in_array($v, $validLetters, true) ? $v : null;
    } else {
        $answers[$id] = null;
    }
}

// 2. CONFIGURATION (moved from frontend JS)
// ============================================================

// Which letter maps to which column (1-4) for each situation.
// Column order: [col1=B, col2=C, col3=A, col4=N]
$rowColumns = [
    1  => ['B','A','C','D'],
    2  => ['A','C','D','B'],
    3  => ['B','D','A','C'],
    4  => ['B','A','D','C'],
    5  => ['C','A','D','B'],
    6  => ['D','C','B','A'],
    7  => ['B','A','C','D'],
    8  => ['A','B','D','C'],
    9  => ['D','B','C','A'],
    10 => ['D','B','A','C'],
    11 => ['A','B','C','D'],
    12 => ['D','B','C','A'],
];

// Column index → negotiation style code
$columnStyles = ['B', 'C', 'A', 'N'];

$styleNames = [
    'B' => 'Balanced',
    'C' => 'Comforting',
    'A' => 'Assertive',
    'N' => 'Negotiator / Collaborative',
];

$styleDescriptions = [
    'B' => 'Balanced (B) – You maintain a steady, fair-minded approach, blending firmness with flexibility.',
    'C' => 'Comforting (C) – You emphasise harmony, empathy and support, keeping relationships positive.',
    'A' => 'Assertive (A) – You drive for results, speak up clearly and protect your goals strongly.',
    'N' => 'Negotiator / Collaborative (N) – You look for trade-offs and creative deals that work for all sides.',
];

$styleMeaningPhrases = [
    'B' => 'blend firmness with flexibility and aim for agreements that feel fair to everyone',
    'C' => 'focus on harmony, empathy and ensuring people feel heard and supported',
    'A' => 'push for a result confidently and take the lead in discussions',
    'N' => 'focus on negotiation, discussion and mutual gain',
];

$styleAdjectives = [
    'A' => 'Assertive',
    'N' => 'Collaborative',
    'B' => 'Balanced / compromising',
    'C' => 'Comforting / accommodating',
];

$styleLowPhrases = [
    'B' => 'compromising (Balanced)',
    'C' => 'accommodating (Comforting)',
    'A' => 'hard-pushing (Assertive)',
    'N' => 'deal-making (Negotiator / Collaborative)',
];

$styleTips = [
    'A' => [
        "Pause before responding and ask at least one open question to understand the other side's real concern.",
        "Clearly separate your non-negotiables from areas where you are flexible.",
        "Watch tone and body language so your confidence doesn't feel like pressure.",
    ],
    'N' => [
        "Summarise the other side's point of view out loud before you propose solutions.",
        "Generate two or three options and invite them to choose or combine.",
        "Set clear limits so collaboration doesn't turn into saying 'yes' to everything.",
    ],
    'B' => [
        "Clarify your top 1–2 priorities so you don't over-balance and lose what you really need.",
        "When you have enough information, commit to a decision instead of keeping all options open.",
        "Practise saying 'no' or 'not like this' when a deal feels unfair.",
    ],
    'C' => [
        "Prepare your key ask in advance so you don't soften it too much in the conversation.",
        "Use 'I' statements: 'I need…' instead of only 'Is it okay if…'.",
        "Notice when you are about to give in just to avoid discomfort and pause before agreeing.",
    ],
];

$totalQuestions = 12;


// ============================================================
// 3. CALCULATE SCORES
// ============================================================
$scores   = ['B' => 0, 'C' => 0, 'A' => 0, 'N' => 0];
$answered = 0;

// Per-situation column selection — needed to build styleAnalysisTable
$situationResults = []; // [ situationId => [ 'chosen' => 'B', 'colIndex' => 0 ] ]

for ($id = 1; $id <= $totalQuestions; $id++) {
    $ans = isset($answers[$id]) ? strtoupper(trim($answers[$id])) : null;
    if (!$ans) {
        $situationResults[$id] = ['chosen' => null, 'colIndex' => -1];
        continue;
    }
    $answered++;
    $row      = $rowColumns[$id];          // e.g. ['B','A','C','D']
    $colIndex = array_search($ans, $row);  // 0-3 or false

    $situationResults[$id] = [
        'chosen'   => $ans,
        'colIndex' => $colIndex !== false ? (int)$colIndex : -1,
    ];

    if ($colIndex !== false) {
        $style = $columnStyles[$colIndex];
        $scores[$style]++;
    }
}

// Ring counts per column (for tfoot)
$ringCounts = [0, 0, 0, 0];
foreach ($situationResults as $id => $res) {
    if ($res['colIndex'] >= 0) {
        $ringCounts[$res['colIndex']]++;
    }
}


// ============================================================
// 4. DOMINANT STYLE
// ============================================================
$maxScore = max($scores);
$topStyles = array_keys(array_filter($scores, fn($v) => $v === $maxScore));

// Sort all codes by score descending — used for summary
arsort($scores);
$sortedCodes = array_keys($scores);
$primaryCode   = $sortedCodes[0];
$secondaryCode = isset($sortedCodes[1]) ? $sortedCodes[1] : null;

if (count($topStyles) === 1) {
    $topStyleLabel = "Dominant style: {$styleNames[$primaryCode]} ({$primaryCode})  •  {$scores[$primaryCode]} of {$totalQuestions}";
    $styleDescription = $styleDescriptions[$primaryCode];
} else {
    $names = array_map(fn($code) => "{$styleNames[$code]} ({$code})", $topStyles);
    $topStyleLabel = "Blended style: " . implode(", ", $names) . "  •  {$maxScore} of {$totalQuestions} each";
    $styleDescription = "You draw on more than one negotiation style and can switch depending on the situation.";
}

// Answered hint
if ($answered === $totalQuestions) {
    $answeredHint = "All 12 situations were answered. Scores match official worksheet logic.";
} else {
    $answeredHint = "You answered {$answered} of {$totalQuestions} situations. Bars still use /12 scale, so consider retaking for full accuracy.";
}


// ============================================================
// 5. SUMMARY TEXT
// ============================================================
$summaryHtml = "";
if ($primaryCode) {
    $primaryAdj     = $styleAdjectives[$primaryCode] ?? $styleNames[$primaryCode];
    $primaryMeaning = $styleMeaningPhrases[$primaryCode];

    $secondaryLine = "";
    if ($secondaryCode && $scores[$secondaryCode] > 0 && $secondaryCode !== $primaryCode) {
        $secondaryAdj  = $styleAdjectives[$secondaryCode] ?? $styleNames[$secondaryCode];
        $secondaryLine = "with a strong <strong>{$secondaryCode} — {$secondaryAdj} tendency</strong>.";
    }

    $lowestCodes = array_slice($sortedCodes, 2);
    $lowSentence = "";
    if (count($lowestCodes) >= 2) {
        $low1 = $lowestCodes[0];
        $low2 = $lowestCodes[1];
        $lowSentence = "You are not too {$styleLowPhrases[$low1]} and least likely to be {$styleLowPhrases[$low2]} unless needed.";
    } elseif (count($lowestCodes) === 1) {
        $low1 = $lowestCodes[0];
        $lowSentence = "You are relatively less driven by {$styleLowPhrases[$low1]} unless needed.";
    }

    $hasSec = ($secondaryCode && $scores[$secondaryCode] > 0 && $secondaryCode !== $primaryCode);
    $secAdj = $hasSec ? ($styleAdjectives[$secondaryCode] ?? $styleNames[$secondaryCode]) : '';
    $meaningLine = "Meaning — you {$primaryMeaning}" .
        ($hasSec ? ", but also show a " . strtolower($secAdj) . " side in some situations." : ".");

    $summaryHtml = "
        <h3>SUMMARY OF YOUR NEGOTIATION STYLE</h3>
        <p>
            You are primarily:<br>
            <strong>{$primaryCode} — {$primaryAdj} negotiator</strong><br>
            " . ($secondaryLine ? $secondaryLine . "<br><br>" : "<br>") . "
            {$meaningLine}<br>
            " . ($lowSentence ? $lowSentence : "") . "
        </p>
    ";
}


// ============================================================
// 6. TIPS TEXT
// ============================================================
$tipsHtml = "";
if ($primaryCode && isset($styleTips[$primaryCode])) {
    $tipList = implode("", array_map(fn($t) => "<li>{$t}</li>", $styleTips[$primaryCode]));
    $hasSec  = ($secondaryCode && $scores[$secondaryCode] > 0 && $secondaryCode !== $primaryCode);
    $secAdj  = $hasSec ? strtolower($styleAdjectives[$secondaryCode] ?? $styleNames[$secondaryCode]) : '';
    $bonusLine = $hasSec
        ? "<br><strong>Bonus:</strong> Lean on your {$secAdj} side when the other person needs more of that style."
        : "";

    $tipsHtml = "
        <h3>PRACTICAL TIPS TO USE YOUR STYLE BETTER</h3>
        <p>Based on your primary style, try these in your next negotiation:</p>
        <ul>{$tipList}</ul>
        <p>{$bonusLine}</p>
    ";
}


// ============================================================
// 7. TABLE DATA  (sent as structured arrays — frontend renders them)
// ============================================================

// selectedActionsTable: [ { id, chosen } ]
$selectedActions = [];
for ($id = 1; $id <= $totalQuestions; $id++) {
    $selectedActions[] = [
        'id'     => $id,
        'chosen' => $situationResults[$id]['chosen'] ?? '-',
    ];
}

// styleAnalysisTable: [ { id, columns: ['B','A','C','D'], chosen: 'B', colIndex: 0 } ]
$styleAnalysisRows = [];
for ($id = 1; $id <= $totalQuestions; $id++) {
    $styleAnalysisRows[] = [
        'id'       => $id,
        'columns'  => $rowColumns[$id],       // the 4 letters for this row
        'chosen'   => $situationResults[$id]['chosen'] ?? null,
        'colIndex' => $situationResults[$id]['colIndex'],
    ];
}

// Dominant style label for footer
$maxRing   = max($ringCounts);
$dominant  = array_values(array_filter($columnStyles, fn($s, $i) => $ringCounts[$i] === $maxRing, ARRAY_FILTER_USE_BOTH));
$dominantStyleText = "Dominant Negotiating Style: " . (count($dominant) ? implode(", ", $dominant) : "—");


// ============================================================
// 8. RESPOND
// ============================================================
json_response(200, [
    "status"           => "success",
    "scores"           => $scores,
    "answered"         => $answered,
    "totalQuestions"   => $totalQuestions,
    "topStyleLabel"    => $topStyleLabel,
    "styleDescription" => $styleDescription,
    "answeredHint"     => $answeredHint,
    "ringCounts"       => $ringCounts,
    "dominantStyleText"=> $dominantStyleText,
    "summaryHtml"      => $summaryHtml,
    "tipsHtml"         => $tipsHtml,
    "selectedActions"  => $selectedActions,
    "styleAnalysisRows"=> $styleAnalysisRows,
]);
