<?php
// api/score.php — Managerial Response Exercise
// Validates 64 answers, runs all scoring server-side, returns pre-built HTML.
// Correction factors / style names never reach the browser as raw data.

require __DIR__ . '/_common.php';
require_post();

$body = read_json_body();
verify_token_or_403((string)($body['token'] ?? ''));
rate_limit('score', 30);

$answers = $body['answers'] ?? [];

// ── Validate answers ─────────────────────────────────────────────────────────
if (!is_array($answers) || count($answers) !== 64) {
    json_response(400, ['success' => false, 'error' => 'Expected 64 answers']);
}
for ($i = 1; $i <= 64; $i++) {
    $v = $answers[(string)$i] ?? $answers[$i] ?? null;
    if ($v !== 1 && $v !== 2) {
        json_response(400, ['success' => false, 'error' => "Answer for pair $i must be 1 or 2"]);
    }
}
$ans = [];
for ($i = 1; $i <= 64; $i++) {
    $ans[$i] = (int)($answers[(string)$i] ?? $answers[$i]);
}

// ── Correction factors (server-side only) ────────────────────────────────────
$styles = [
    ['name' => 'DESERTER',      'cf' =>  1],
    ['name' => 'MISSIONARY',    'cf' =>  2],
    ['name' => 'AUTOCRAT',      'cf' =>  1],
    ['name' => 'COMPROMISER',   'cf' =>  0],
    ['name' => 'BEAUROCRAT',    'cf' =>  3],
    ['name' => 'DEVELOPER',     'cf' => -1],
    ['name' => 'BEN. AUTOCRAT', 'cf' =>  0],
    ['name' => 'EXECUTIVE',     'cf' => -4],
];

// ── Totals ───────────────────────────────────────────────────────────────────
$total1s = 0;
$total2s = 0;
foreach ($ans as $v) {
    if ($v === 1) $total1s++;
    else          $total2s++;
}

// ── Row / column counts ───────────────────────────────────────────────────────
// Rows  = 8 rows × 8 cols  (pairs 1-8, 9-16, … 57-64)
// Each row corresponds to one management style.
$rowData    = [];   // [ ['ones'=>n, 'cells'=>[1,2,1,...8 values]] ]
$colTwos    = array_fill(0, 8, 0);
$finalScores = [];
$maxScore   = PHP_INT_MIN;

for ($r = 0; $r < 8; $r++) {
    $ones  = 0;
    $cells = [];
    for ($c = 0; $c < 8; $c++) {
        $n = $r * 8 + $c + 1;
        $v = $ans[$n];
        $cells[] = $v;
        if ($v === 1) $ones++;
        if ($v === 2) $colTwos[$c]++;
    }
    $final = $ones + $styles[$r]['cf'];
    if ($final > $maxScore) $maxScore = $final;
    $rowData[]     = ['ones' => $ones, 'cells' => $cells];
    $finalScores[] = ['raw' => $ones, 'final' => $final, 'style' => $styles[$r]['name']];
}

// ── Build score-grid HTML (fully resolved colours — no CSS vars) ──────────────
function scoreGridHTML(array $rowData, array $colTwos, int $total1s, int $total2s): string {
    $html  = '<thead><tr>';
    for ($c = 0; $c < 8; $c++) $html .= '<th></th>';
    $html .= '<th class="ones-hdr">1\'s</th></tr></thead><tbody>';

    foreach ($rowData as $r => $row) {
        $html .= '<tr>';
        foreach ($row['cells'] as $c => $v) {
            $n      = $r * 8 + $c + 1;
            $qLabel = str_pad($n, 2, '0', STR_PAD_LEFT);
            $html  .= '<td class="v'.$v.'"><span class="q-num">'.$qLabel.'</span>'
                    . '<span class="q-ans">'.$v.'</span></td>';
        }
        $html .= '<td class="ones-cell"><span class="q-num">1\'s</span>'
               . '<span class="q-ans">'.$row['ones'].'</span></td></tr>';
    }

    // Twos-row
    $html .= '<tr class="twos-row">';
    for ($c = 0; $c < 8; $c++) {
        $html .= '<td><span class="q-num">2\'s</span>'
               . '<span class="q-ans">'.$colTwos[$c].'</span></td>';
    }
    $html .= '<td class="ones-cell" style="background:rgba(139,92,246,0.12);border:2px solid var(--primary);vertical-align:middle;padding:4px 2px;">'
           . '<span style="display:block;font-size:10px;font-weight:800;color:#fff;background:rgba(244,63,94,0.7);border-radius:4px;padding:2px 4px;margin-bottom:3px;">1\'s: '.$total1s.'</span>'
           . '<span style="display:block;font-size:10px;font-weight:800;color:#fff;background:rgba(6,182,212,0.7);border-radius:4px;padding:2px 4px;">2\'s: '.$total2s.'</span>'
           . '</td>';
    $html .= '</tr></tbody>';

    return $html;
}

// ── Build PDF score-grid HTML (white/print-safe colours) ─────────────────────
function scoreGridPDFHTML(array $rowData, array $colTwos, int $total1s, int $total2s): string {
    $html  = '<thead><tr>';
    for ($c = 0; $c < 8; $c++) $html .= '<th></th>';
    $html .= '<th class="ones-hdr">1\'s</th></tr></thead><tbody>';

    foreach ($rowData as $r => $row) {
        $html .= '<tr>';
        foreach ($row['cells'] as $c => $v) {
            $n      = $r * 8 + $c + 1;
            $qLabel = str_pad($n, 2, '0', STR_PAD_LEFT);
            $html  .= '<td class="v'.$v.'"><span class="q-num">'.$qLabel.'</span>'
                    . '<span class="q-ans">'.$v.'</span></td>';
        }
        $html .= '<td class="ones-cell"><span class="q-num">1\'s</span>'
               . '<span class="q-ans">'.$row['ones'].'</span></td></tr>';
    }

    $html .= '<tr class="twos-row">';
    for ($c = 0; $c < 8; $c++) {
        $html .= '<td><span class="q-num">2\'s</span>'
               . '<span class="q-ans">'.$colTwos[$c].'</span></td>';
    }
    $html .= '<td style="background:#cffafe;border-left:2px solid #06b6d4;vertical-align:middle;padding:4px 2px;">'
           . '<span style="display:block;font-size:10px;font-weight:800;color:#fff;background:#f43f5e;border-radius:4px;padding:2px 4px;margin-bottom:3px;">1\'s: '.$total1s.'</span>'
           . '<span style="display:block;font-size:10px;font-weight:800;color:#fff;background:#06b6d4;border-radius:4px;padding:2px 4px;">2\'s: '.$total2s.'</span>'
           . '</td>';
    $html .= '</tr></tbody>';

    return $html;
}

// ── Correction-factor table HTML ──────────────────────────────────────────────
// Returned as pre-built HTML so the CF values never appear in JS source.
function cfTableHTML(array $styles): string {
    $rows  = '';
    foreach ($styles as $i => $s) {
        $cf   = $s['cf'] >= 0 ? '+' . $s['cf'] : (string)$s['cf'];
        $rows .= '<tr><td>'.($i+1).'</td><td>'.$s['name'].'</td><td>'.$cf.'</td></tr>';
    }
    return '<thead><tr><th>#</th><th>Style</th><th>Correction Factor</th></tr></thead><tbody>'.$rows.'</tbody>';
}

// ── Response ─────────────────────────────────────────────────────────────────
echo json_encode([
    'success'          => true,
    'total1s'          => $total1s,
    'total2s'          => $total2s,
    'finalScores'      => $finalScores,   // [{style, raw, final}]
    'maxScore'         => $maxScore,
    'scoreGridHTML'    => scoreGridHTML($rowData, $colTwos, $total1s, $total2s),
    'scoreGridPDFHTML' => scoreGridPDFHTML($rowData, $colTwos, $total1s, $total2s),
    'cfTableHTML'      => cfTableHTML($styles),
]);
