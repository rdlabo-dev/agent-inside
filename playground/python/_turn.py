import turn_wasm as wasm


class Turn:
    valid_read_plugins = staticmethod(wasm.Turn.valid_read_plugins)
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

    @staticmethod
    def read_fact_size(fact):
        # Reject lone surrogates before the JavaScript bridge replaces them.
        fact.encode()
        return wasm.Turn.read_fact_size(fact)

    @staticmethod
    def usage(left, right):
        # Pyodide otherwise sends large integers as BigInt to an f64 binding.
        value = wasm.Turn.usage(float(left), float(right))
        return int(value) if isinstance(value, (float, int)) else None

    def __init__(self):
        self.turn = wasm.Turn.new()

    def step(self, value):
        return self.turn.step(value)

    def read_fields(self, schemas, count):
        return self.turn.read_fields(schemas, count)

    def read_measurement(self, selections):
        return self.turn.read_measurement(selections)

    def read_facts(self, replies):
        return self.turn.read_facts(replies)

    def __del__(self):
        self.turn.free()
