# PHP examples

## Ask about stock offline

Run the [setup commands](README.md#try-it-offline) and save this as
`stock.php` in the repository root. It uses the real runtime and a
scripted model. Run `php -d ffi.enable=1 stock.php` to see `12 bottles`.

```php
<?php
use AgentInside\Agent;

require __DIR__.'/vendor/autoload.php';

function stock(string $sku): int
{
    return ['red' => 12, 'white' => 4][$sku];
}

$model = static function (string $question, array $request, array $tools): array|string {
    if (isset($request['review'])) {
        $call = $request['review'];
        return $call['name'] === 'stock' && $call['args']->sku === $question ? 'accept' : 'retry';
    }
    if ($request['evidence']) {
        return ['text' => $request['evidence'][0]['result'].' bottles'];
    }
    return ['calls' => [['name' => 'stock', 'args' => ['sku' => $question]]]];
};

$agent = new Agent(model: $model, tools: [stock(...)]);
echo $agent->run('red'), PHP_EOL;
```

The script takes a known SKU as its entire question. The
[Laravel and SQLite example](../../examples/php-laravel/README.md)
shows how to scope an inventory method to a shop, read an updated count
and stop a lookup after permission is revoked.

## Check the SDK

The syntax floor is PHP 8.2. The SDK checks (`composer test`) passed on
Linux arm64 with the native Rust library loaded through FFI on these CLI
builds (NTS):

| PHP | Composer | Additional checks |
| --- | --- | --- |
| 8.2.37 | 2.5.5 | Laravel inventory, PSR-12, PHPStan |
| 8.3.38, 8.4.29, 8.5.14 | 2.9.3 | SDK tests only |

After `composer install` at the repository root, run `composer check` for
PSR-12 formatting, PSR-4 autoloading and PHPStan level 5. The
[dependency rule](../../sdk/php/tests/DependencyRule.php) permits only
`Agent` to reference other SDK classes and keeps the Chat Completions
adapter outside it. This prevents static cycles. Use `composer format`
to apply formatting. The [full check](../../sdk/php/check.sh) runs these
checks. The pinned tools are development dependencies only. Applications
that require the package do not install them.

Compare [TypeScript examples](../typescript/examples.md).
