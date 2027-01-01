import json
from pathlib import Path

from agent_inside import AgentPlugin
from labels import order_status_label

screen = json.loads(Path(__file__).with_name("screen.json").read_text())
catalogs: dict[str, dict[str, str]] = screen["labels"]


def display_labels(selected: str, rendered: str, share: bool) -> dict[str, str] | None:
    return catalogs.get(selected) if share and selected == rendered else None


def order_plugins(selected: str, rendered: str, share: bool) -> list[AgentPlugin]:
    labels = display_labels(selected, rendered, share)
    return [order_status_label(screen["question"], dict(labels))] if labels else []
