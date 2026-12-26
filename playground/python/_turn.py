import turn_wasm as wasm


class Turn:
    valid_thread_id = staticmethod(wasm.Turn.valid_thread_id)
    action_thread = staticmethod(wasm.Turn.action_thread)
    stop_message = staticmethod(wasm.Turn.stop_message)
    stream = staticmethod(wasm.Turn.stream)
    valid_filename = staticmethod(wasm.Turn.valid_filename)
    media_type = staticmethod(wasm.Turn.media_type)
    accepts_files = staticmethod(wasm.Turn.accepts_files)
    catalog = staticmethod(wasm.Turn.catalog)
    review_context = staticmethod(wasm.Turn.review_context)
    describe = staticmethod(wasm.Turn.describe)
    text_limit = staticmethod(wasm.Turn.text_limit)
    limit_reason = staticmethod(wasm.Turn.limit_reason)

    @staticmethod
    def usage(left, right):
        # Pyodide otherwise sends large integers as BigInt to an f64 binding.
        value = wasm.Turn.usage(float(left), float(right))
        return int(value) if isinstance(value, (float, int)) else None

    def __init__(self):
        self.turn = wasm.Turn.new()

    def step(self, value):
        return self.turn.step(value)

    def __del__(self):
        self.turn.free()
