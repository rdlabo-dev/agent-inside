import turn_wasm as wasm


class Turn:
    def __init__(self):
        self.turn = wasm.Turn.new()

    def step(self, value):
        return self.turn.step(value)

    def __del__(self):
        self.turn.free()
