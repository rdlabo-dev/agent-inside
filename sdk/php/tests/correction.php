<?php

declare(strict_types=1);

use AgentInside\{Agent, ChatCompletions, Tool};

$fixtures = file_get_contents(__DIR__.'/../../../test/fixtures/tool-contract/argument-correction.v1.json');
foreach (json_decode($fixtures, true, flags: JSON_THROW_ON_ERROR) as $case) {
    $reads = [];
    $stock = Tool::read(function (string $sku) use (&$reads): int {
        $reads[] = $sku;
        return ['red' => 12, 'white' => 4][$sku];
    }, 'stock');

    $attempts = 0;
    $reviews = 0;
    $post = function (array $payload) use ($case, &$attempts, &$reviews): array {
        check(!str_contains(json_encode($payload, JSON_THROW_ON_ERROR), 'hiddenTool'));
        $data = chatData($payload);
        if ($payload['model'] === 'judge') {
            ++$reviews;
            check(!array_key_exists('rejectedArguments', $data));
            check($data['question'] === $case['question']);
            check($data['proposal']['name'] === 'stock');
            $sku = $data['proposal']['args']['sku'];
            $choice = $sku !== $data['question'] ? 'arguments' : 'accept';
            return completion('decide', json_encode(['choice' => $choice], JSON_THROW_ON_ERROR));
        }

        $question = $case['question'];
        check(in_array(['role' => 'user', 'content' => $question], $payload['messages'], true));
        ++$attempts;
        if (!$data) {
            check($attempts === 1);
            check(!isset($payload['tool_choice']));
            $sku = $case['initialSku'];
        } elseif (isset($data['rejectedArguments'])) {
            check($data === ['rejectedArguments' => ['sku' => $case['initialSku']]]);
            check($data['rejectedArguments']['sku'] !== $question);
            check($payload['tool_choice']['function']['name'] === 'stock');
            check($payload['parallel_tool_calls'] === false);
            $sku = $question;
        } else {
            check(!isset($payload['tool_choice']));
            check(array_keys($data) === ['evidence']);
            $text = $data['evidence'][0]['result'].' bottles';
            return ['choices' => [['finish_reason' => 'stop', 'message' => ['content' => $text]]]];
        }
        return completion('stock', json_encode(['sku' => $sku], JSON_THROW_ON_ERROR));
    };
    $hidden = Tool::read(fn () => throw new LogicException(), 'hiddenTool');
    $agent = new Agent(new ChatCompletions('small', $post, 'judge'), [$stock, $hidden], authorize: fn ($name) => $name === 'stock');
    $answer = $agent->run($case['question']);
    check($answer === ($case['question'] === 'red' ? '12 bottles' : '4 bottles'));
    check($reads === [$case['question']] && $attempts === 3 && $reviews === 2);
}
