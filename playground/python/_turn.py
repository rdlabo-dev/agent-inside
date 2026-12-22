import turn_wasm as wasm


class Turn:
    stream = staticmethod(wasm.Turn.stream)
    valid_filename = staticmethod(wasm.Turn.valid_filename)
    media_type = staticmethod(wasm.Turn.media_type)
    accepts_files = staticmethod(wasm.Turn.accepts_files)
    catalog = staticmethod(wasm.Turn.catalog)
    direct_catalog = staticmethod(wasm.Turn.direct_catalog)
    public_preview = staticmethod(wasm.Turn.public_preview)
    review_context = staticmethod(wasm.Turn.review_context)
    describe = staticmethod(wasm.Turn.describe)

    @staticmethod
    def usage(left, right):
        # Pyodide otherwise sends large integers as BigInt to an f64 binding.
        value = wasm.Turn.usage(float(left), float(right))
        return int(value) if isinstance(value, (float, int)) else None

    @staticmethod
    def allows(question_bytes, request_bytes, used, budget):
        return wasm.Turn.allows(question_bytes, request_bytes, used, budget)

    def __init__(self):
        self.turn = wasm.Turn.new()

    def step(self, value):
        return self.turn.step(value)

    def __del__(self):
        self.turn.free()
