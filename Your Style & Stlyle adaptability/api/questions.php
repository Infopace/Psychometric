<?php
// api/questions.php — Adaptability Style assessment
//
// Two responsibilities:
//   1. Issue a session-bound token (replaces the leaked shared secret).
//   2. Serve the 8 scenario blocks (4 pairs × 2 scenarios × 3 questions).

require __DIR__ . '/_common.php';
require_post();

$body  = read_json_body();
$bootstrap = !empty($body['bootstrap']);

if (!$bootstrap) {
    $provided = (string)($body['token'] ?? '');
    verify_token_or_403($provided);
}

$token = issue_token();
rate_limit('questions', 30);

// ── Scenario + question data ──────────────────────────────────────────────────
// Structure:
//   pairs[0..3]  → 4 pairs (S1–S4)
//   Each pair has two scenarios (a, b)
//   Each scenario has: title, prefix, questions[3]
$pairs = [

  // ── Pair 1 — S1 (Rose) ───────────────────────────────────────────────────
  [
    'style'  => 'S1',
    'color'  => 'rose',
    'scen_a' => [
      'title'     => 'When an employee I manage demonstrates a lack of knowledge or experience but is excited to begin a new task...',
      'prefix'    => 's1',
      'questions' => [
        'I provide concrete steps for performing the task.',
        'I provide frequent feedback on task performance.',
        'I make most of the decisions about how to perform the task.',
      ],
    ],
    'scen_b' => [
      'title'     => 'When a person I manage is new to a particular task and is beginning to learn how to do it...',
      'prefix'    => 's2',
      'questions' => [
        'I provide specific task instructions.',
        'I acknowledge the person\'s progress to date.',
        'I take the lead in action planning regarding the task.',
      ],
    ],
  ],

  // ── Pair 2 — S2 (Amber) ──────────────────────────────────────────────────
  [
    'style'  => 'S2',
    'color'  => 'amber',
    'scen_a' => [
      'title'     => 'When an employee feels overwhelmed and confused on a task for lack of competence...',
      'prefix'    => 's3',
      'questions' => [
        'I provide frequent feedback on task performance',
        'I find ways to assure the person that progress is being made.',
        'I offer an opportunity to discuss concerns and shares ideas.',
      ],
    ],
    'scen_b' => [
      'title'     => 'When an employee is beginning to develop new skills but is discouraged...',
      'prefix'    => 's4',
      'questions' => [
        'I listen in an accepting manner.',
        'I continue to praise the person for development on the task so far.',
        'I provide feedback about task progress.',
      ],
    ],
  ],

  // ── Pair 3 — S3 (Emerald) ────────────────────────────────────────────────
  [
    'style'  => 'S3',
    'color'  => 'emerald',
    'scen_a' => [
      'title'     => 'When an employee has skills and experience but is not confident...',
      'prefix'    => 's5',
      'questions' => [
        'I serve as a sounding board, encouraging a discussion of concerns and ideas about the task.',
        'I encourage self-reliant problem solving with regard to the task.',
        'I provide praise for accomplishment on the task so far.',
      ],
    ],
    'scen_b' => [
      'title'     => 'Once an employee has learned a task and is starting to work independently...',
      'prefix'    => 's6',
      'questions' => [
        'I reassure the person of success on the task.',
        'I provide support while learning continues on the task.',
        'I communicate a solid rationale for the importance of the task.',
      ],
    ],
  ],

  // ── Pair 4 — S4 (Violet) ─────────────────────────────────────────────────
  [
    'style'  => 'S4',
    'color'  => 'violet',
    'scen_a' => [
      'title'     => 'When an employee has demonstrated the ability to perform a task at a high level...',
      'prefix'    => 's7',
      'questions' => [
        'I challenge the person to even higher levels of performance on the task.',
        'I express appreciation for contributions to the organization.',
        'I let the person take the lead in decision making on the task.',
      ],
    ],
    'scen_b' => [
      'title'     => 'When an employee is able to perform a task and is confident in the ability to do...',
      'prefix'    => 's8',
      'questions' => [
        'I provide opportunities to share in successes on the task.',
        'I let the person take the lead in goal setting regarding the task.',
        'I reward their contributions to the organization through their performance on the task.',
      ],
    ],
  ],

];

json_response(200, [
    'success' => true,
    'token'   => $token,
    'pairs'   => $pairs,
]);
