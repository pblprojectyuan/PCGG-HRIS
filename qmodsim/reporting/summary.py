"""Text and JSON reporting of QMODSIM results."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np


def _jsonable(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {str(k): _jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_jsonable(v) for v in obj]
    if isinstance(obj, np.ndarray):
        return [_jsonable(v) for v in obj.tolist()]
    if isinstance(obj, (np.floating, np.integer)):
        return obj.item()
    if isinstance(obj, (bool, int, float, str)) or obj is None:
        return obj
    return str(obj)


def write_json(results: dict[str, Any], path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(_jsonable(results), indent=2), encoding="utf-8")
    return path


def _row(label: str, value: Any) -> str:
    if isinstance(value, float):
        value = f"{value:,.8g}"
    return f"| {label} | {value} |"


def _flatten(prefix: str, value: Any) -> list[str]:
    if isinstance(value, dict):
        return [line for k, v in value.items() for line in _flatten(f"{prefix}.{k}", v)]
    if isinstance(value, (list, tuple, np.ndarray)):
        return [_row(prefix, ", ".join(f"{float(x):.4g}" for x in value))]
    return [_row(prefix, value)]


def render_markdown(results: dict[str, Any]) -> str:
    """Flatten the nested result dict into a Markdown run report."""
    lines = ["# QMODSIM run report", ""]
    for module, values in results.items():
        lines += [f"## {module}", "", "| metric | value |", "|---|---|"]
        for key, value in values.items():
            lines += _flatten(key, value)
        lines.append("")
    return "\n".join(lines)


def write_markdown(results: dict[str, Any], path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(render_markdown(results), encoding="utf-8")
    return path
