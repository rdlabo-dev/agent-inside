import turn_wasm as wasm


class Turn:
    valid_plugins = staticmethod(wasm.Turn.valid_plugins)
    hook_changes = staticmethod(wasm.Turn.hook_changes)
    plugin_changes = staticmethod(wasm.Turn.plugin_changes)
    valid_app_json = staticmethod(wasm.Turn.valid_app_json)
    valid_model_json = staticmethod(wasm.Turn.valid_model_json)
    valid_thread_id = staticmethod(wasm.Turn.valid_thread_id)
    use_read_history = staticmethod(wasm.Turn.use_read_history)
    action_thread = staticmethod(wasm.Turn.action_thread)
    stop_message = staticmethod(wasm.Turn.stop_message)
    stream = staticmethod(wasm.Turn.stream)
    valid_filename = staticmethod(wasm.Turn.valid_filename)
    media_type = staticmethod(wasm.Turn.media_type)
    catalog = staticmethod(wasm.Turn.catalog)
    describe = staticmethod(wasm.Turn.describe)
    body_limit = staticmethod(wasm.Turn.body_limit)
    text_limit = staticmethod(wasm.Turn.text_limit)
    limit_reason = staticmethod(wasm.Turn.limit_reason)
    request_omission = staticmethod(wasm.Turn.request_omission)

    @staticmethod
    def usage(left, right):
        # Pyodide otherwise sends large integers as BigInt to an f64 binding.
        value = wasm.Turn.usage(float(left), float(right))
        return int(value) if isinstance(value, (float, int)) else None

    def __init__(self):
        self.turn = wasm.Turn.new()

    def step(self, value):
        return self.turn.step(value)

    def reads_match(self, schemas):
        return self.turn.reads_match(schemas)

    def __del__(self):
        self.turn.free()
