# PHP tools

Expose an existing method on a service bound to the authenticated shop.
For example, the [Laravel inventory service](../../examples/php-laravel/inventory.php)
takes its shop from the application. The model sees only `sku`.

```php
use AgentInside\Tool;

$stock = Tool::read($inventory->stock(...), 'stock', 'Count bottles by SKU');
```

Use a named function or method with typed `string`, `int` or `bool`
parameters. Nullable optional parameters default to null. Wrap anonymous
functions in `Tool::read($fn, 'stock')`. Return only JSON values suitable for
the model.

Required inputs must be present. Extra keys and values of the wrong type
are rejected. Validate business constraints, including whether the SKU
exists, in your service. For large records, select only the public fields
before returning. PHP has no per-tool `toModelOutput` or `paginate` option.

Use the agent's [authorize callback](api.md#register-a-lookup) to check
access. Register a [versioned action](confirmation.md) for writes.
For schema and output options in TypeScript, see [tools](../typescript/tools.md).
