<?php

declare(strict_types=1);

use AgentInside\Tool;

require __DIR__ . '/../../../vendor/autoload.php';

function checkTool(bool $ok): void
{
    if (!$ok) {
        throw new RuntimeException('Tool assertion failed at line ' . debug_backtrace()[0]['line']);
    }
}

function rejectsTool(callable $operation): void
{
    try {
        $operation();
    } catch (InvalidArgumentException) {
        return;
    }
    throw new RuntimeException('Expected an invalid tool or argument');
}

function stock(string $sku, ?bool $sale = null): array
{
    return [$sku, $sale];
}

$read = Tool::read(stock(...));
checkTool($read->name === 'stock' && !$read->isAction);
checkTool($read->parameters['required'] === ['sku']);
checkTool($read->invoke((object) ['sku' => '赤🍷']) === ['赤🍷', null]);
checkTool($read->invoke((object) ['sale' => false, 'sku' => 'red']) === ['red', false]);
checkTool($read->validate((object) ['sku' => 'red', 'sale' => null]));

// Reject type coercion, malformed strings, missing fields and extra fields.
foreach ([
    ['sku' => 'red', 'sale' => 0],
    ['sku' => "\xff"],
    ['sale' => true],
    ['sku' => 'red', 'unknown' => true],
] as $invalid) {
    checkTool(!$read->validate((object) $invalid));
}
rejectsTool(fn () => $read->invoke((object) ['sku' => 1]));
rejectsTool(fn () => Tool::read(fn ($value) => $value, 'lookup'));
rejectsTool(fn () => Tool::read(fn (int ...$ids) => $ids, 'lookup'));
checkTool(json_encode(Tool::read(fn () => 1, 'count')->parameters['properties']) === '{}');

$writes = [];
$execute = function (int $qty, string $expectedVersion, string $idempotencyKey) use (&$writes): string {
    $writes[] = [$qty, $expectedVersion, $idempotencyKey];
    return 'updated';
};
$preview = fn (int $qty): array => ['revision' => 'v1', 'summary' => 'Set quantity', 'changes' => ['qty' => ['after' => $qty]]];
$action = Tool::action($execute, $preview, 'updateStock');
checkTool($action->isAction && array_keys($action->parameters['properties']) === ['qty']);
$args = (object) ['qty' => 3];
checkTool($action->preview($args) === $preview(3));
// Quantities must be safe integers, even when PHP could coerce a value.
foreach ([9007199254740992, 3.0, '3', null, new stdClass()] as $invalid) {
    checkTool(!$action->validate((object) ['qty' => $invalid]));
}
rejectsTool(fn () => $action->invoke((object) ['qty' => '3'], 'v1', 'op'));

// Only the host can supply execution metadata.
rejectsTool(fn () => $action->invoke($args));
rejectsTool(fn () => $action->invoke($args, ' ', 'op'));
rejectsTool(fn () => $action->preview((object) ['qty' => 3, 'expectedVersion' => 'model']));
rejectsTool(fn () => $action->invoke((object) ['qty' => 3, 'idempotencyKey' => 'model'], 'v1', 'op'));
checkTool($writes === []);
checkTool($action->invoke($args, 'v1', 'op') === 'updated');
checkTool($writes === [[3, 'v1', 'op']]);

// Preview and execute agree on names, types and required fields, independent of order.
rejectsTool(fn () => Tool::action($execute, fn (int $other) => [], 'wrong'));
rejectsTool(fn () => Tool::action($preview, $preview, 'missing'));
$update = fn (string $sku, ?int $qty, string $expectedVersion, string $idempotencyKey) => [$sku, $qty];
$reordered = Tool::action($update, fn (?int $qty, string $sku) => [$sku, $qty], 'update');
$named = (object) ['qty' => 3, 'sku' => 'red'];
checkTool($reordered->preview($named) === ['red', 3]);
checkTool($reordered->invoke($named, 'v1', 'op') === ['red', 3]);
rejectsTool(fn () => Tool::action($update, fn (string $sku, ?int $qty = null) => [], 'optional'));
rejectsTool(fn () => Tool::action($update, fn (string $sku, ?bool $qty) => [], 'type'));
