<?php
// api/questions.php — Conflict Handling Intention Assessment
// Issues a session-bound token and serves the 15 questions.

require __DIR__ . '/_common.php';
require_post();

$body = read_json_body();
$bootstrap = !empty($body['bootstrap']);
if (!$bootstrap) {
    verify_token_or_403((string)($body['token'] ?? ''));
}
$token = issue_token();
rate_limit('questions', 30);

 $questions = [
    ["id" => 1, "text" => "I argue my case / points with my team members to show the merits of my position / decision."],
    ["id" => 2, "text" => "I negotiate with my team-members so that a compromise can be reached."],
    ["id" => 3, "text" => "I try to satisfy the expectations of my team members."],
    ["id" => 4, "text" => "I try to investigate an issue with my team-members to find a solution acceptable to us."],
    ["id" => 5, "text" => "I am firm in pursuing my side of the issue."],
    ["id" => 6, "text" => "I attempt to avoid being put on the spot and try to keep my conflict with team-members to myself."],
    ["id" => 7, "text" => "I hold on to my solution to a problem."],
    ["id" => 8, "text" => "I use give-and-take so a compromise can be made."],
    ["id" => 9, "text" => "I exchange accurate information with my team-members to solve a problem together."],
    ["id" => 10, "text" => "I avoid open discussion of my difference with my team-members."],
    ["id" => 11, "text" => "I accommodate the wishes of my team-members."],
    ["id" => 12, "text" => "I try to bring all our concerns out in the open so the issues can be resolved in the best possible way."],
    ["id" => 13, "text" => "I propose a middle ground for breaking deadlocks."],
    ["id" => 14, "text" => "I go along with the suggestions of my team-members."],
    ["id" => 15, "text" => "I try to keep my disagreements with my team-members to myself in order to control hard feelings."]
];

json_response(200, ['status' => 'success', 'token' => $token, 'questions' => $questions]);
