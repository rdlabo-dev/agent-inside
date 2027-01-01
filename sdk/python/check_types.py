"""Keep SDK data declarations in _types.py without importing the bindings."""

import ast
from pathlib import Path


def name(node, aliases):
    if isinstance(node, ast.Name):
        return aliases.get(node.id, node.id)
    if isinstance(node, ast.Attribute):
        return node.attr
    if isinstance(node, ast.Subscript):
        return name(node.value, aliases)
    if isinstance(node, ast.Call):
        return name(node.func, aliases)
    return None


def declaration(node, aliases):
    match node:
        case ast.TypeAlias():
            return True
        case ast.ClassDef(bases=bases, decorator_list=decorators):
            return any(name(base, aliases) in {"Protocol", "TypedDict", "NamedTuple"} for base in bases) or any(
                name(d, aliases) == "dataclass" for d in decorators
            )
        case ast.AnnAssign(annotation=annotation):
            return name(annotation, aliases) == "TypeAlias"
        case ast.Assign(value=ast.Call() as call):
            return name(call, aliases) in {"TypedDict", "NamedTuple"}
    return False


def check(path):
    tree = ast.parse(path.read_text(), filename=str(path))
    aliases = {
        item.asname: item.name
        for statement in ast.walk(tree)
        if isinstance(statement, ast.ImportFrom)
        for item in statement.names
        if item.asname
    }
    # A subclass of a local TypedDict is itself a type declaration.
    for statement in tree.body:
        if isinstance(statement, ast.ClassDef) and any(name(base, aliases) == "TypedDict" for base in statement.bases):
            aliases[statement.name] = "TypedDict"
    if path.name != "_types.py":
        for node in ast.walk(tree):
            if declaration(node, aliases):
                raise SystemExit(f"{path}:{node.lineno}: move type declarations to _types.py")
        return

    for node in ast.walk(tree):
        match node:
            case ast.Lambda():
                pass
            case ast.Call() if name(node, aliases) not in {"dataclass", "TypedDict", "NamedTuple"}:
                pass
            case ast.Import() | ast.ImportFrom() | ast.Pass():
                continue
            case ast.Expr(value=ast.Constant(value=value)) if isinstance(value, str) or value is Ellipsis:
                continue
            case ast.AnnAssign(value=None | ast.Constant()) if node not in tree.body:
                continue
            case ast.FunctionDef(body=body) | ast.AsyncFunctionDef(body=body) if node not in tree.body:
                if ast.get_docstring(node) is not None:
                    body = body[1:]
                match body:
                    case [ast.Expr(value=ast.Constant(value=value))] if value is Ellipsis:
                        continue
            case _ if not isinstance(node, ast.stmt) or declaration(node, aliases):
                continue
        raise SystemExit(f"{path}:{node.lineno}: only imports and type declarations belong in _types.py")


sdk = Path(__file__).resolve().parent
plugins = sdk.parent.parent / "plugins"
for source in (sdk / "agent_inside").rglob("*.py"):
    check(source)
for pattern in ("sdk/python/*.py", "calculators/*/sdk/python/*.py", "test/*/sdk/python/*.py"):
    for source in plugins.glob(pattern):
        check(source)
