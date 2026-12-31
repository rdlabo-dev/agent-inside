from copy import deepcopy

from calculators import install
from turn import attach, encode, for_turn

IDS = ["zero-probe@1"]
calculate = install(IDS)
question = "Is Balance (g) zero?"


def read(version):
    return dict(
        name="readBalance",
        properties={"grams": dict(type="number", description="Balance (g)", extra=[version])},
        value={"grams": 1200},
    )


def batch():
    tool = {"outputSchema": {"type": "object", "properties": read(True)["properties"]}}
    options = dict(system="setup", tools={"readBalance": tool}, history=[])
    executions = []
    for slot, grams in enumerate([120, 1200]):
        options["history"].append(dict(call=dict(name="readBalance", args=dict(slot=slot)), result={"grams": grams}))
        executions.append(("readBalance", dict(slot=slot), deepcopy(tool)))
    return options, executions


def size(options):
    return len(encode([[question], options]).encode())


def check():
    props = dict(t=dict(type="number", description="Balance (g)"))
    item = dict(name="measure", properties=props, value={"t": 45})
    for change in [
        dict(properties=dict(props, optional={"type": "number"})),
        dict(value={"t": 45, "extra": 0}),
        dict(value={"t": True}),
        dict(value={"t": "45"}),
        dict(value={"t": float("inf")}),
        dict(value={"other": 45}),
        dict(properties=None),
    ]:
        assert calculate(dict(question="Is Balance (g) zero?", reads=[dict(item, **change)])) is None
    for a, b in [(True, 1), (False, 0)]:
        assert calculate(dict(question=question, reads=[read(a), read(b)])) is None
    req, executions = batch()
    before = deepcopy(req)
    first = attach(question, req, executions, calculate)
    assert first != req and req == before
    assert attach(question, req, executions, calculate) == first
    assert attach(question, first, executions, calculate) is first
    assert attach(question, req, executions[:1], calculate) is req

    def fail(_):
        raise RuntimeError("failed")

    assert attach(question, req, executions, fail) is req
    for change in [
        lambda r: r["tools"].clear(),
        lambda r: r["tools"]["readBalance"]["outputSchema"]["properties"].update(read(1)["properties"]),
        lambda r: r["history"][0]["call"]["args"].update(slot=False),
        lambda r: r["history"][0]["call"].update(name="other"),
        lambda r: r.update(files=["doc"]),
        lambda r: r["history"].insert(0, dict(user="earlier")),
    ]:
        altered = deepcopy(req)
        change(altered)
        assert attach(question, altered, executions, calculate) is altered
    for limit in [65535, 65536, 65537]:
        original, executions = batch()
        original["system"] += " " * (limit - size(attach(question, original, executions, calculate)))
        view = attach(question, original, executions, calculate)
        if limit > 65536:
            assert view is original
        else:
            assert size(view) == limit
    model = object()
    assert for_turn(model, []) is model
    for wrong in [None, False, 0, {}, ""]:
        try:
            for_turn(model, wrong)
        except TypeError:
            continue
        raise AssertionError(wrong)
    print("Python boundary: JSON types, receipt binding, replay, budget and invalid settings passed")


if __name__ == "__main__":
    check()
