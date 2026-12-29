<?php
// api/questions.php — Personality Assessment
// Issues a session-bound token and serves the 73 questions. Keeping the
// questions + categories server-side means they never sit in the page source.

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
    ["id" => 1,  "text" => "My approach is combative and straightforward. I want to convince others of my stand.", "category" => "D"],
    ["id" => 2,  "text" => "When starting a meeting I immediately try to guide meeting.", "category" => "S"],
    ["id" => 3,  "text" => "As soon as possible I take over conversation and keep concentrating on facts.", "category" => "R"],
    ["id" => 4,  "text" => "My patience is limited concerning overcoming of objections, especially emotional objections.", "category" => "R"],
    ["id" => 5,  "text" => "My approach is aggressive, but I try to please my partner in conversation.", "category" => "D"],
    ["id" => 6,  "text" => "The youth should use some of experience of older people or try to understand it.", "category" => "S"],
    ["id" => 7,  "text" => "I find it important that other people speak positively about me.", "category" => "R"],
    ["id" => 8,  "text" => "I like to challenge people, ask sharp questions and have an investigative approach.", "category" => "S"],
    ["id" => 9,  "text" => "I do not like to hesitate.", "category" => "D"],
    ["id" => 10, "text" => "For their own good it is sometimes necessary to be strict to children.", "category" => "D"],
    ["id" => 11, "text" => "Marriages of 2 people from different cultures do not last long.", "category" => "R"],
    ["id" => 12, "text" => "I get extremely annoyed if somebody acts excessively submissive and gives in without a fight.", "category" => "D"],
    ["id" => 13, "text" => "Nowadays having a powerful presence (body and face), seems to compensate for a lack of intelligence.", "category" => "D"],
    ["id" => 14, "text" => "Obligatory military service is good for very many boys.", "category" => "S"],
    ["id" => 15, "text" => "For a lot of people it would be a good thing if they went to church/mosque/temple more often.", "category" => "D"],
    ["id" => 16, "text" => "Even when someone finds life not worth living anymore he or she has no right to commit suicide.", "category" => "S"],
    ["id" => 17, "text" => "There should be more rather than less censorship over movies, television, magazines etc.", "category" => "D"],
    ["id" => 18, "text" => "You should never trust word of commercial people.", "category" => "D"],
    ["id" => 19, "text" => "It would be better for society if more severe actions were undertaken.", "category" => "S"],
    ["id" => 20, "text" => "Nowadays in several families children are boss.", "category" => "R"],
    ["id" => 21, "text" => "Bossy types often lack self-confidence, even though they do not realize this themselves.", "category" => "D"],
    ["id" => 22, "text" => "I like to tell people truth straight in to their face.", "category" => "D"],
    ["id" => 23, "text" => "Nowadays people listen too much to opinion of others.", "category" => "R"],
    ["id" => 24, "text" => "Marriage can be taken seriously and last longer by making divorce proceeding more difficult.", "category" => "D"],
    ["id" => 25, "text" => "Today's prison sentences are much too light.", "category" => "S"],
    ["id" => 26, "text" => "Very few people dare to say what they think.", "category" => "R"],
    ["id" => 27, "text" => "There is too much sex and violence on television.", "category" => "S"],
    ["id" => 28, "text" => "It is better that police act more severely against speed limit's violators.", "category" => "D"],
    ["id" => 29, "text" => "The human behavior cannot be altered.", "category" => "R"],
    ["id" => 30, "text" => "It is important that others agree with me.", "category" => "R"],
    ["id" => 31, "text" => "I like to plan all of my activities and land up spending too much time on it.", "category" => "S"],
    ["id" => 32, "text" => "I often give extensive presentations, because I want to give a complete description of all possibilities.", "category" => "D"],
    ["id" => 33, "text" => "After my thorough proposition on a subject, closing is not necessary. I do not like to ask for order/commitment.", "category" => "R"],
    ["id" => 34, "text" => "At end of a conversation I do not hesitate to repeat certain matters if necessary.", "category" => "R"],
    ["id" => 35, "text" => "I often find myself discussing business or browsing through books and magazines at informal meetings.", "category" => "R"],
    ["id" => 36, "text" => "I try to keep my knowledge at right level by attending courses, conferences and seminars.", "category" => "D"],
    ["id" => 37, "text" => "I think it is healthy to speak freely about sex, physical foundations and intimacy.", "category" => "S"],
    ["id" => 38, "text" => "My approach in conversation is logical, I keep to facts. I am pragmatic and feel confident.", "category" => "R"],
    ["id" => 39, "text" => "I hardly ever blush.", "category" => "D"],
    ["id" => 40, "text" => "To reach a solution I like to search for alternatives besides standard method.", "category" => "R"],
    ["id" => 41, "text" => "If I feel very sad, I will never show this in public.", "category" => "R"],
    ["id" => 42, "text" => "Employees in organizations are generally able to reach their goals and supervise themselves.", "category" => "D"],
    ["id" => 43, "text" => "My parents have always stimulated me to get to know and experience things myself.", "category" => "R"],
    ["id" => 44, "text" => "As an effective leader I want my people to give their best, rather than to want best for themselves.", "category" => "S"],
    ["id" => 45, "text" => "Complete openness and sincerity with people is very well possible.", "category" => "S"],
    ["id" => 46, "text" => "When others speak I feel at ease by keeping quiet.", "category" => "D"],
    ["id" => 47, "text" => "When meeting unknown people I seldom feel bored, impatient or lonely.", "category" => "D"],
    ["id" => 48, "text" => "Despite fact that I am really angry, I am able to appear calm.", "category" => "R"],
    ["id" => 49, "text" => "Because every decision has its consequences, I choose to thoroughly sort things out before making a decision.", "category" => "D"],
    ["id" => 50, "text" => "I really do not want to live only to work and no fun.", "category" => "S"],
    ["id" => 51, "text" => "The cause of mistakes is more often found in misunderstanding than in carelessness.", "category" => "S"],
    ["id" => 52, "text" => "It is better that people's experience is regularly checked with new facts and information.", "category" => "S"],
    ["id" => 53, "text" => "After hearing other person's opinion I have often changed my point of view.", "category" => "D"],
    ["id" => 54, "text" => "My follow-up is very good. I take time to assure myself that after fulfilling my obligations other person is satisfied.", "category" => "S"],
    ["id" => 55, "text" => "Sometimes I find it hard to get to point while explaining things. In fact I think I am a little vague.", "category" => "S"],
    ["id" => 56, "text" => "My meetings often begin in a warm and friendly manner. I find this necessary for creating a solid base.", "category" => "D"],
    ["id" => 57, "text" => "Sometimes I would like to escape from a situation in which I feel discouraged or very disappointed.", "category" => "R"],
    ["id" => 58, "text" => "Important decisions in life are usually based upon an instinctive decision-making process.", "category" => "D"],
    ["id" => 59, "text" => "In case people do not understand immediately what I mean, I find it no problem to repeat my story.", "category" => "R"],
    ["id" => 60, "text" => "I like driving at a high speed.", "category" => "D"],
    ["id" => 61, "text" => "After doing something for someone else I make sure he or she is satisfied.", "category" => "S"],
    ["id" => 62, "text" => "Being an entrepreneur is not really ideal. I'd rather be on payroll.", "category" => "S"],
    ["id" => 63, "text" => "When situations get tense I feel obligated to do something about it.", "category" => "D"],
    ["id" => 64, "text" => "I feel good when I am active in, for instance, gardening, swimming and other physical activities.", "category" => "R"],
    ["id" => 65, "text" => "I envy people who give up their careers to start a new life.", "category" => "D"],
    ["id" => 66, "text" => "When something happens unexpectedly, I feel uneasy.", "category" => "D"],
    ["id" => 67, "text" => "I realize that I should eat and drink less than I do.", "category" => "D"],
    ["id" => 68, "text" => "As a child I disliked not being taken seriously by other people.", "category" => "S"],
    ["id" => 69, "text" => "I find it difficult to stop smoking, drinking or go on a diet.", "category" => "D"],
    ["id" => 70, "text" => "To take an important decision at short notice is very hard.", "category" => "R"],
    ["id" => 71, "text" => "When my boss tells me to do something, I do that, even when I disagree.", "category" => "D"],
    ["id" => 72, "text" => "One of greatest virtues, if not greatest, is humbleness.", "category" => "R"],
    ["id" => 73, "text" => "During a conversation I sometimes think to myself: 'Shut up, you are talking too much'.", "category" => "R"],
];

json_response(200, ["status" => "success", "token" => $token, "questions" => $questions]);
