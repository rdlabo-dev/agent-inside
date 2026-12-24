"""Check the SDK source, including package imports, without loading the native extension."""

from graphlib import CycleError, TopologicalSorter

import grimp

graph = grimp.build_graph("agent_inside", cache_dir=None)
if graph.chain_exists("agent_inside.providers", "agent_inside._agent"):
    raise SystemExit("Model providers cannot depend on the agent")

dependencies = TopologicalSorter()
for module in sorted(graph.modules):
    imports = graph.find_modules_directly_imported_by(module)
    if module == "agent_inside" or module.startswith("agent_inside._"):
        for target in imports:
            if target in {"agent_inside.mcp", "agent_inside.providers", "agent_inside.redis"}:
                raise SystemExit(f"Core cannot import an adapter: {module} -> {target}")
    dependencies.add(module, *sorted(imports))

try:
    dependencies.prepare()
except CycleError as error:
    raise SystemExit("Circular import: " + " -> ".join(reversed(error.args[1]))) from None
