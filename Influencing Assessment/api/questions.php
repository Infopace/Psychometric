<?php
// api/questions.php — Influencing Tactics Assessment
// Issues a session-bound token and serves the 33 statements + scoring config.
// All assessment data stays server-side; the client never sees it raw.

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
    "I obtain support of other colleagues/company people in getting the colleague to act on my request.",
    "I make colleague feel important by noting that only he has brains, talent and experience to do what I want.",
    "I write a detailed action plan for my colleagues to justify the ideas that I want them to implement.",
    "I demand in no uncertain terms that the colleague does exactly what I want.",
    "I offer an exchange in which I will do something that my colleague wants if he will do what I want.",
    "I act very humble and polite while making my request.",
    "I make sure that my colleague does not receive extra stock / benefits until he or she complies with my request.",
    "I appeal to higher management to put pressure on colleagues.",
    "I simply direct my colleagues to do what I want.",
    "I remind my colleague of how I have helped him in the past and imply that I want compliance with my request.",
    "I file a report with higher management as a means of pressuring my colleague to do what I want.",
    "I go out of my way to make my colleague feel good about me before asking him to do what I want.",
    "I threaten my colleague with an unsatisfactory performance report unless he does what I want.",
    "I send my colleague to higher management to let him deal with the problem.",
    "I threaten not to recommend my colleagues for sales promotion support unless I obtain compliance with my request.",
    "I sympathise with my colleagues about the added problems that my request could cause.",
    "I tell my colleague that the work has to be done as I specify, unless he can propose a better way.",
    "I use logical arguments in order to convince my colleagues to do what I want.",
    "I provide my colleagues with special treatment / benefits such as extra credit in exchange for doing what I want.",
    "I wait until my colleague appears to be in a receptive mood before asking him to do what I want.",
    "I set a date or time deadline for my colleagues to do what I want.",
    "I act in a friendly manner toward my colleagues before making my request.",
    "I present facts, figures or other information to my colleagues in support of my position.",
    "I obtain support and co-operation of my management or other colleagues to back up my request.",
    "I hint at or actually threaten to terminate (fire) my colleagues if he does not do what I want.",
    "I obtain informal support of higher management to back me up in getting what I want.",
    "I offer to make a personal sacrifice such as giving up my free time if my colleagues will do what I want.",
    "I scold my colleague so that he will realise that I am serious about my request.",
    "I promise or actually give my colleague an incentive so that he will do what I want.",
    "I offer to help with my colleague's work if he will do what I want.",
    "I very carefully explain to my colleagues the reasons for my request.",
    "I repeatedly remind my colleagues of what I want.",
    "I point out to my colleague that organisational rules require that he comply with my request."
];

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

// S = spacer, D15 = dotted divider — mirrors the JS constants exactly
$S   = ["label" => "",    "val" => null, "isSpace" => true];
$D15 = ["label" => "................................", "val" => null];

$customTicks = [
    "Friendliness" => [
        ["label"=>"25+","val"=>25],["label"=>"24","val"=>24],["label"=>"23","val"=>23],["label"=>"22","val"=>22],
        ["label"=>"21","val"=>21],["label"=>"20","val"=>20],["label"=>"19","val"=>19],
        $S,
        ["label"=>"18...........................................", "val"=>18],
        $S,
        ["label"=>"17","val"=>17],
        $S,
        ["label"=>"16","val"=>16],["label"=>"15","val"=>15],
        $S,$S,
        ["label"=>"14...........................................", "val"=>14],
        ["label"=>"13","val"=>13],["label"=>"12","val"=>12],["label"=>"11","val"=>11],
        ["label"=>"10","val"=>10],["label"=>"9","val"=>9],["label"=>"8","val"=>8],
        ["label"=>"7","val"=>7],["label"=>"6","val"=>6]
    ],
    "Bargaining" => [
        ["label"=>"24-25","val"=>25],["label"=>"22-23","val"=>23],["label"=>"20-21","val"=>21],["label"=>"18-19","val"=>19],
        ["label"=>"16-17","val"=>17],["label"=>"14-15","val"=>15],["label"=>"12-13","val"=>13],
        $S,$D15,
        ["label"=>"11","val"=>11],
        $S,
        ["label"=>"10","val"=>10],
        $S,
        ["label"=>"9","val"=>9],
        $S,$S,$D15,
        ["label"=>"8","val"=>8],["label"=>"7","val"=>7],["label"=>"6","val"=>6],["label"=>"5","val"=>5]
    ],
    "Reason" => [
        ["label"=>"20","val"=>20],
        $S,
        ["label"=>"19","val"=>19],
        $S,
        ["label"=>"18","val"=>18],["label"=>"17","val"=>17],["label"=>"16","val"=>16],
        $S,
        ["label"=>"15..........................................","val"=>15],
        $S,$S,
        ["label"=>"14","val"=>14],
        $S,
        ["label"=>"13","val"=>13],
        $S,$S,$D15,
        ["label"=>"11","val"=>11],["label"=>"10","val"=>10],["label"=>"9","val"=>9],
        ["label"=>"8","val"=>8],["label"=>"7","val"=>7],["label"=>"6","val"=>6],
        ["label"=>"5","val"=>5],["label"=>"4","val"=>4]
    ],
    "Assertiveness" => [
        ["label"=>"25","val"=>25],["label"=>"24","val"=>24],["label"=>"23","val"=>23],["label"=>"22","val"=>22],
        ["label"=>"21","val"=>21],
        $S,
        ["label"=>"20","val"=>20],["label"=>"19","val"=>19],
        ["label"=>"18............................","val"=>18],
        $S,
        ["label"=>"17","val"=>17],
        $S,
        ["label"=>"16","val"=>16],
        $S,$S,
        ["label"=>"15","val"=>15],
        $D15,
        ["label"=>"14","val"=>14],["label"=>"13","val"=>13],["label"=>"12","val"=>12],["label"=>"11","val"=>11],
        ["label"=>"10","val"=>10],["label"=>"9","val"=>9],["label"=>"8","val"=>8],["label"=>"7","val"=>7]
    ],
    "Sanctions" => [
        ["label"=>"15+","val"=>15],["label"=>"14","val"=>14],["label"=>"13","val"=>13],["label"=>"12","val"=>12],
        ["label"=>"11","val"=>11],["label"=>"10","val"=>10],["label"=>"9","val"=>9],["label"=>"8","val"=>8],
        $D15,$S,
        ["label"=>"7","val"=>7],
        $S,$S,$S,
        ["label"=>"6","val"=>6],
        $S,$D15,$S,
        ["label"=>"5","val"=>5]
    ],
    "HigherAuthority" => [
        ["label"=>"15+","val"=>15],["label"=>"14","val"=>14],["label"=>"13","val"=>13],["label"=>"12","val"=>12],
        ["label"=>"11","val"=>11],["label"=>"10","val"=>10],["label"=>"9","val"=>9],["label"=>"8","val"=>8],
        $D15,$S,
        ["label"=>"7","val"=>7],
        $S,$S,$S,
        ["label"=>"6","val"=>6],
        $S,$D15,
        ["label"=>"5","val"=>5],
        $S,$S,$S,$S,$S,$S,
        ["label"=>"4","val"=>4]
    ],
    "Coalition" => [
        $S,
        ["label"=>"10","val"=>10],["label"=>"9","val"=>9],
        $S,
        ["label"=>"8","val"=>8],
        $S,
        ["label"=>"7","val"=>7],
        $S,
        ["label"=>"6.............","val"=>6],
        $S,
        ["label"=>"5","val"=>5],
        $S,$S,$S,$S,
        ["label"=>"4","val"=>4],
        $D15,
        ["label"=>"3","val"=>3],
        $S,$S,$S,$S,$S,$S,
        ["label"=>"2","val"=>2]
    ]
];


json_response(200, [
    "status"      => "success",
    "token"       => $token,
    "questions"   => $questions,
    "groups"      => $groups,
    "groupOrder"  => $groupOrder,
    "customTicks" => $customTicks,
]);
