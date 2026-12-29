<?php
// api/score.php — Personality Assessment
// Validates 73 answers + company/role profile, runs all scoring server-side,
// returns totals/percentages/interpretation/company/role/solutions HTML.

require __DIR__ . '/_common.php';
require_post();

$body = read_json_body();
verify_token_or_403((string)($body['token'] ?? ''));
rate_limit('score', 30);

if (!isset($body['answers']) || !is_array($body['answers'])) {
    json_response(400, ["status" => "error", "message" => "No answers received."]);
}

// Coerce 73 answers to 0/1 ints (defensive). company/role are whitelisted below
// by array_key lookups against the fixed config maps, so unknown keys fall back.
$answers = [];
for ($i = 1; $i <= 73; $i++) {
    $v = $body['answers']["q{$i}"] ?? $body['answers'][$i] ?? 0;
    $answers["q{$i}"] = ((int)$v === 1) ? 1 : 0;
}
$companyKey = is_string($body['company'] ?? null) ? $body['company'] : 'default';
$roleKey    = is_string($body['role'] ?? null)    ? $body['role']    : 'none';

// 2. CONFIGURATION DATA (moved from frontend JS)
// ============================================================

// --- 2a. BANDS (Lookup table for score → percentage conversion) ---
$BANDS = [
    'A' => [
        ['score' => 19, 'value' => 100],
        ['score' => 17, 'value' => 80],
        ['score' => 16, 'value' => 70],
        ['score' => 15, 'value' => 60],
        ['score' => 12, 'value' => 40],
        ['score' => 10, 'value' => 20],
        ['score' => 7,  'value' => 10],
        ['score' => 5,  'value' => 5],
        ['score' => 3,  'value' => 0],
    ],
    'B' => [
        ['score' => 19, 'value' => 100],
        ['score' => 17, 'value' => 70],
        ['score' => 15, 'value' => 50],
        ['score' => 13, 'value' => 30],
        ['score' => 10, 'value' => 10],
        ['score' => 5,  'value' => 0],
    ],
    'C' => [
        ['score' => 14, 'value' => 100],
        ['score' => 12, 'value' => 70],
        ['score' => 11, 'value' => 60],
        ['score' => 10, 'value' => 50],
        ['score' => 8,  'value' => 30],
        ['score' => 6,  'value' => 10],
        ['score' => 3,  'value' => 0],
    ],
];

// --- 2b. PART_II_MAP (Which question IDs belong to which category) ---
$PART_II_MAP = [
    'A' => [1, 5, 9, 10, 12, 13, 15, 17, 18, 21, 22, 24, 28, 32, 36, 39, 42, 46, 47, 49, 53, 56, 58, 60, 63, 65, 66, 67, 69, 71],
    'B' => [3, 4, 7, 11, 20, 23, 26, 29, 30, 33, 34, 35, 38, 40, 41, 43, 48, 57, 59, 64, 70, 72, 73],
    'C' => [2, 6, 8, 14, 16, 19, 25, 27, 31, 37, 44, 45, 50, 51, 52, 54, 55, 61, 62, 68],
];

// --- 2c. COMPANY_CONFIGS ---
$COMPANY_CONFIGS = [
    'default' => [
        'name'        => 'Default Profile',
        'description' => 'Generic interpretation without strict cutoffs.',
        'thresholds'  => ['high' => 70, 'medium' => 40],
        'preferred'   => null,
    ],
    'salesCorp' => [
        'name'        => 'Sales Corp – Sales Role',
        'description' => 'Customer-facing sales role; prefers high Dominant and Social, moderate Reserved.',
        'thresholds'  => ['high' => 70, 'medium' => 40],
        'preferred'   => [
            'A' => ['min' => 70],
            'C' => ['min' => 65],
            'B' => ['max' => 60],
        ],
    ],
    'researchInc' => [
        'name'        => 'Research Inc – Analyst Role',
        'description' => 'Analytical role; prefers higher Reserved, balanced Dominant and Social.',
        'thresholds'  => ['high' => 70, 'medium' => 40],
        'preferred'   => [
            'B' => ['min' => 70],
            'A' => ['max' => 75],
            'C' => ['max' => 75],
        ],
    ],
];

// --- 2d. ROLE_PROFILES ---
$ROLE_PROFILES = [
    'none' => [
        'name'      => 'No specific role selected',
        'preferred' => null,
    ],
    'tech' => [
        'name'      => 'Tech / Developer',
        'preferred' => [
            'B' => ['min' => 65],
            'A' => ['min' => 40, 'max' => 75],
            'C' => ['min' => 35, 'max' => 70],
        ],
    ],
    'ba' => [
        'name'      => 'Business Analyst',
        'preferred' => [
            'A' => ['min' => 70],
            'C' => ['min' => 50],
            'B' => ['max' => 75],
        ],
    ],
    'digital' => [
        'name'      => 'Digital / Marketing / Social Media',
        'preferred' => [
            'C' => ['min' => 70],
            'A' => ['min' => 50],
            'B' => ['min' => 35, 'max' => 75],
        ],
    ],
];

// Category display names (A=Dominant, B=Reserved, C=Social)
$CAT_NAMES = ['A' => 'Dominant', 'B' => 'Reserved', 'C' => 'Social'];


// ============================================================
// 3. SCORING FUNCTIONS
// ============================================================

/**
 * Linear interpolation: converts a raw score into a percentage
 * using the lookup BANDS table for the given category.
 */
function calculateBandScore($rawScore, $bands) {
    if ($rawScore >= $bands[0]['score']) return $bands[0]['value'];
    if ($rawScore <= $bands[count($bands) - 1]['score']) return $bands[count($bands) - 1]['value'];

    for ($i = 0; $i < count($bands) - 1; $i++) {
        $high = $bands[$i];
        $low  = $bands[$i + 1];

        if ($rawScore <= $high['score'] && $rawScore >= $low['score']) {
            $rangeScore = $high['score'] - $low['score'];
            $rangeVal   = $high['value'] - $low['value'];
            $position   = $high['score'] - $rawScore;
            return $high['value'] - ($position * ($rangeVal / $rangeScore));
        }
    }
    return 0;
}

/**
 * Calculate Part II raw totals and Part III percentages.
 */
function calculatePartIIIScores($answers, $PART_II_MAP, $BANDS) {
    $totals = ['A' => 0, 'B' => 0, 'C' => 0];

    foreach (['A', 'B', 'C'] as $cat) {
        foreach ($PART_II_MAP[$cat] as $qNum) {
            $key = "q{$qNum}";
            $totals[$cat] += isset($answers[$key]) ? (int)$answers[$key] : 0;
        }
    }

    $percentages = [
        'A' => calculateBandScore($totals['A'], $BANDS['A']),
        'B' => calculateBandScore($totals['B'], $BANDS['B']),
        'C' => calculateBandScore($totals['C'], $BANDS['C']),
    ];

    return ['totals' => $totals, 'percentages' => $percentages];
}

/**
 * Build personality interpretation text.
 */
function buildInterpretation($percentages, $CAT_NAMES) {
    $ordered = $percentages;
    arsort($ordered);
    reset($ordered);

    $topCat = key($ordered);
    $topVal = current($ordered);
    end($ordered);
    $minVal = current($ordered);
    $diff   = $topVal - $minVal;

    $topName = $CAT_NAMES[$topCat];

    $descriptions = [
        'A' => "Direct, decisive, likes control and quick results. Often takes charge and drives action.",
        'B' => "Reflective, calm and cautious. Prefers structure, preparation and working at their own pace.",
        'C' => "Warm, expressive and people-oriented. Enjoys interaction, collaboration and building relationships.",
    ];

    $text = "Your highest score is in <strong>{$topName}</strong> (" . round($topVal) . "%). " . $descriptions[$topCat];

    // Dynamic explanation
    $dynamicExplanation = "";
    $inNeutralZone = false;
    foreach ($percentages as $pct) {
        if ($pct >= 60 && $pct <= 70) { $inNeutralZone = true; break; }
    }

    if ($diff < 20) {
        $dynamicExplanation = "Because of difference between highest and lowest point is less than 20%, this implies that, depending on situation, you can be <u>Dominant</u>, <u>Reserved</u> or <u>Social</u> (Situational/Adaptive).";
    } else {
        $dynamicExplanation = "The difference between your highest and lowest point is " . round($diff) . "%, implying a distinct preference for your dominant style over others.";
    }

    if ($inNeutralZone) {
        $dynamicExplanation .= " <strong>The band between 60% and 70% is treated as a NEUTRAL ZONE.</strong>";
    }

    return ['text' => $text, 'diff' => $diff, 'dynamicExplanation' => $dynamicExplanation];
}

/**
 * Evaluate company criteria match.
 */
function evaluateCompanyCriteria($percentages, $companyKey, $COMPANY_CONFIGS, $CAT_NAMES) {
    $cfg = isset($COMPANY_CONFIGS[$companyKey]) ? $COMPANY_CONFIGS[$companyKey] : $COMPANY_CONFIGS['default'];

    if (empty($cfg['preferred'])) {
        return [
            'summary'      => "No strict company criteria configured. Use personality interpretation above as main reference.",
            'improvements' => [],
        ];
    }

    $improvements = [];
    $allMatched   = true;

    foreach ($cfg['preferred'] as $cat => $rules) {
        $pct     = isset($percentages[$cat]) ? $percentages[$cat] : 0;
        $catName = isset($CAT_NAMES[$cat]) ? $CAT_NAMES[$cat] : $cat;

        if (isset($rules['min']) && $pct < $rules['min']) {
            $allMatched = false;
            $improvements[] = "Increase your <strong>{$catName}</strong> behavior (current: " . round($pct) . "%, required: at least {$rules['min']}%).";
        }
        if (isset($rules['max']) && $pct > $rules['max']) {
            $allMatched = false;
            $improvements[] = "Reduce very strong <strong>{$catName}</strong> behavior (current: " . round($pct) . "%, preferred: below {$rules['max']}%).";
        }
    }

    $cfgName = $cfg['name'];
    $summary = $allMatched
        ? "Based on selected company profile (<strong>{$cfgName}</strong>), your scores align well with desired pattern."
        : "For selected company profile (<strong>{$cfgName}</strong>), some scores differ from ideal pattern. See suggestions below.";

    return ['summary' => $summary, 'improvements' => $improvements];
}

/**
 * Evaluate role fit.
 */
function evaluateRoleFit($percentages, $roleKey, $ROLE_PROFILES, $CAT_NAMES) {
    $roleCfg = isset($ROLE_PROFILES[$roleKey]) ? $ROLE_PROFILES[$roleKey] : $ROLE_PROFILES['none'];

    if (empty($roleCfg['preferred'])) {
        return [
            'summary'     => "No specific role selected, so no role-based prediction is applied.",
            'suggestions' => [],
        ];
    }

    $suggestions = [];
    $mismatches  = 0;
    $roleName    = $roleCfg['name'];

    foreach ($roleCfg['preferred'] as $cat => $rules) {
        $pct     = isset($percentages[$cat]) ? $percentages[$cat] : 0;
        $catName = isset($CAT_NAMES[$cat]) ? $CAT_NAMES[$cat] : $cat;

        if (isset($rules['min']) && $pct < $rules['min']) {
            $mismatches++;
            $suggestions[] = "For role <strong>{$roleName}</strong>, a stronger <strong>{$catName}</strong> style is helpful (current: " . round($pct) . "%, target: &ge; {$rules['min']}%).";
        }
        if (isset($rules['max']) && $pct > $rules['max']) {
            $mismatches++;
            $suggestions[] = "For role <strong>{$roleName}</strong>, a slightly lower level of <strong>{$catName}</strong> is preferred (current: " . round($pct) . "%, target: &le; {$rules['max']}%).";
        }
    }

    if ($mismatches === 0) {
        $summary = "Your profile is a <strong>good fit</strong> for <strong>{$roleName}</strong> role.";
    } elseif ($mismatches === 1) {
        $summary = "You are a <strong>partial fit</strong> for <strong>{$roleName}</strong> role, with one main area to adjust.";
    } else {
        $summary = "Your current profile has <strong>multiple gaps</strong> compared to ideal pattern for <strong>{$roleName}</strong>. The points below show where you may need development.";
    }

    return ['summary' => $summary, 'suggestions' => $suggestions];
}

/**
 * Build personal growth solution cards.
 */
function buildSolutions($percentages) {
    $A = $percentages['A'];
    $B = $percentages['B'];
    $C = $percentages['C'];
    $solutions = [];

    if ($A >= 70) {
        $solutions[] = [
            'title' => "Balancing strong Dominant behavior",
            'tag'   => "Dominant high",
            'body'  => [
                "Pause before deciding and ask at least one person for input.",
                "Use phrases like \"What do you think?\" to signal openness.",
                "Schedule short check-ins rather than pushing constantly for immediate results.",
            ],
        ];
    } elseif ($A <= 40) {
        $solutions[] = [
            'title' => "Building healthy assertiveness",
            'tag'   => "Dominant low",
            'body'  => [
                "Volunteer to lead small tasks (summarizing a meeting, coordinating a simple activity).",
                "Practice stating your opinion clearly once in each group discussion.",
                "Prepare 2–3 key points before important meetings to boost confidence.",
            ],
        ];
    }

    if ($B >= 70) {
        $solutions[] = [
            'title' => "Turning reflection into visible value",
            'tag'   => "Reserved high",
            'body'  => [
                "Share your analysis in writing before or after meetings.",
                "Set a personal rule to speak at least once per meeting.",
                "Let others know when you need time to think, and agree on a time to respond.",
            ],
        ];
    } elseif ($B <= 40) {
        $solutions[] = [
            'title' => "Adding more thoughtful pauses",
            'tag'   => "Reserved low",
            'body'  => [
                "Count to three silently before answering complex questions.",
                "Write down decisions and double-check them later to refine your process.",
                "Schedule short reflection blocks in your day to review what went well and what didn't.",
            ],
        ];
    }

    if ($C >= 70) {
        $solutions[] = [
            'title' => "Using strong Social skills wisely",
            'tag'   => "Social high",
            'body'  => [
                "Protect your focus by blocking out time without interruptions.",
                "Notice when conversations drift and gently bring them back to goal.",
                "Say \"no\" to non-essential requests so your energy is used where it matters most.",
            ],
        ];
    } elseif ($C <= 40) {
        $solutions[] = [
            'title' => "Building comfortable connection",
            'tag'   => "Social low",
            'body'  => [
                "Start with simple interactions (greet colleagues, ask one friendly question).",
                "Prepare a few neutral topics (projects, learning, hobbies) for conversations.",
                "Join small-group discussions before bigger social events.",
            ],
        ];
    }

    if (empty($solutions)) {
        $solutions[] = [
            'title' => "Balanced profile – fine-tuning",
            'tag'   => "Balanced profile",
            'body'  => [
                "Identify which style is needed most in your current role and intentionally lean into it when required.",
                "Ask trusted colleagues how they experience you in each dimension (Dominant, Reserved, Social).",
                "Set one small behavior goal per week (e.g., \"this week I will ask more clarifying questions\").",
            ],
        ];
    }

    return $solutions;
}


// ============================================================
// 4. RUN SCORING
// ============================================================
$result       = calculatePartIIIScores($answers, $PART_II_MAP, $BANDS);
$totals       = $result['totals'];
$percentages  = $result['percentages'];

$interpretation  = buildInterpretation($percentages, $CAT_NAMES);
$companyEval     = evaluateCompanyCriteria($percentages, $companyKey, $COMPANY_CONFIGS, $CAT_NAMES);
$roleEval        = evaluateRoleFit($percentages, $roleKey, $ROLE_PROFILES, $CAT_NAMES);
$solutions       = buildSolutions($percentages);


// ============================================================
// 5. RETURN RESULT
// ============================================================
json_response(200, [
    "status"         => "success",
    "totals"         => $totals,
    "percentages"    => $percentages,
    "interpretation" => $interpretation,
    "companyEval"    => $companyEval,
    "roleEval"       => $roleEval,
    "solutions"      => $solutions,
]);
