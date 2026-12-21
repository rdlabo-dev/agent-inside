import turn_wasm as wasm


class Turn:
    image = staticmethod(wasm.Turn.image)

    @staticmethod
    def allows(question_bytes, request_bytes, used, budget):
        return wasm.Turn.allows(question_bytes, request_bytes, used, budget)

    def __init__(self):
        self.turn = wasm.Turn.new()

    def step(self, value):
        return self.turn.step(value)

    def __del__(self):
        self.turn.free()
