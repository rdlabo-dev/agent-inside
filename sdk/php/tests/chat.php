<?php

declare(strict_types=1);

use AgentInside\ChatCompletions;

require_once __DIR__.'/../../../vendor/autoload.php';

function checkChat(bool $ok): void
{
    if (!$ok) {
        throw new RuntimeException('Chat request or response did not match');
    }
}

/** Find structured user data independently of prompt wording and message order. */
function chatData(array $payload): array
{
    $data = [];
    foreach ($payload['messages'] as $message) {
        $value = json_decode($message['content'], true);
        if (!is_array($value)) {
            continue;
        }
        checkChat($message['role'] === 'user');
        checkChat(!array_intersect_key($data, $value));
        $data += $value;
    }
    return $data;
}

function completion(string $name, string $args): array
{
    $function = ['name' => $name, 'arguments' => $args];
    $call = ['type' => 'function', 'id' => '1', 'function' => $function];
    return ['choices' => [['finish_reason' => 'tool_calls', 'message' => ['tool_calls' => [$call]]]]];
}

$requests = [];
$replies = [
    completion('stock', '{"sku":"red"}'),
    ['choices' => [['finish_reason' => 'stop', 'message' => ['content' => '12 bottles']]]],
    completion('decide', '{"choice":"accept"}'),
];
$model = new ChatCompletions('small', function (array $payload) use (&$requests, &$replies): array {
    $requests[] = $payload;
    return array_shift($replies);
}, 'judge');
$tools = [[
    'name' => 'stock', 'description' => 'Stock', 'kind' => 'read',
    'parameters' => ['type' => 'object'], 'internal' => 'private',
]];
$generation = ['generate' => ['system' => 'Read inventory', 'maxParallelReads' => 1], 'private' => true];
$call = $model('Stock?', $generation, $tools)['calls'][0];
checkChat($call['name'] === 'stock' && $call['args']->sku === 'red');
checkChat(in_array(['role' => 'system', 'content' => 'Read inventory'], $requests[0]['messages'], true));
checkChat($requests[0]['tools'][0]['function']['name'] === 'stock');
checkChat($requests[0]['parallel_tool_calls'] === false);
$evidence = [['call' => $call, 'result' => 12]];
$text = $model('Stock?', $generation + ['evidence' => $evidence], []);
checkChat($text === ['text' => '12 bottles'] && !isset($requests[1]['tools']));
$expected = [['call' => ['name' => 'stock', 'args' => ['sku' => 'red']], 'result' => 12]];
checkChat(chatData($requests[1])['evidence'] === $expected);
$review = [
    'review' => $call, 'rubric' => '{"criteria":{"accept":"supported","retry":"incorrect"}}',
    'evidence' => $evidence, 'private' => true,
];
checkChat($model('Stock?', $review, $tools) === 'accept');
checkChat($requests[2]['model'] === 'judge' && $requests[2]['tool_choice']['function']['name'] === 'decide');
checkChat(chatData($requests[2])['evidence'] === $expected);
checkChat(!str_contains(json_encode($requests, JSON_THROW_ON_ERROR), 'private'));

$duplicate = completion('stock', '{}');
$duplicate['choices'][0]['message']['tool_calls'][] = $duplicate['choices'][0]['message']['tool_calls'][0];
foreach ([
    [$generation, completion('stock', '[]')],
    [$generation, completion('hidden', '{}')],
    [$generation, $duplicate],
    [$review, completion('decide', '{"choice":"approved"}')],
    [$review, ['choices' => [['finish_reason' => 'stop', 'message' => ['content' => 'accept']]]]],
] as [$request, $badReply]) {
    $replies[] = $badReply;
    try {
        $model('Stock?', $request, $tools);
        throw new RuntimeException('Accepted invalid completion');
    } catch (UnexpectedValueException) {
    }
}

// A clarification is a text reply, not a provider function.
$ask = ['generate' => ['system' => 'Ask for the SKU', 'required' => 'ask_user']];
$replies[] = ['choices' => [['finish_reason' => 'stop', 'message' => ['content' => 'Which SKU?']]]];
checkChat($model('Stock?', $ask, []) === ['text' => 'Which SKU?']);
checkChat(!isset($requests[array_key_last($requests)]['tool_choice']));
