import sys

from agent_inside._turn import Turn

assert Turn.usage(2, 3) == 5
assert Turn.usage(None, 1) is None
print(Turn.catalog(next(sys.stdin)))
turn = Turn()
for line in sys.stdin:
    print(turn.step(line))
