"""Master Blender build script for Boy & Bot 3D assets.

Usage:
    blender --background --python tools/blender/build_all.py
"""

from __future__ import annotations

import json
from pathlib import Path
import sys

sys.dont_write_bytecode = True

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from common_style import POLY_BUDGETS
from gen_bot_parts import generate_all_bot_assets
from gen_characters import generate_all_character_assets
from gen_world_props import generate_all_world_props


def build_all(output_dir: Path | None = None) -> dict:
    """Generate all 14 .glb assets and write assets.manifest.json."""
    target_dir = output_dir or (REPO_ROOT / "public" / "assets" / "models")
    target_dir.mkdir(parents=True, exist_ok=True)

    entries: list[dict] = []
    entries.extend(generate_all_bot_assets(target_dir))
    entries.extend(generate_all_character_assets(target_dir))
    entries.extend(generate_all_world_props(target_dir))

    expected_ids = set(POLY_BUDGETS.keys())
    built_ids = {entry["id"] for entry in entries}
    if built_ids != expected_ids:
        missing = sorted(expected_ids - built_ids)
        extra = sorted(built_ids - expected_ids)
        raise RuntimeError(f"Asset set mismatch: missing={missing}, extra={extra}")

    manifest = {"assets": entries}
    manifest_path = target_dir / "assets.manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print(f"[build_all] Generated {len(entries)} assets -> {manifest_path}")
    for entry in entries:
        budget = POLY_BUDGETS[entry["id"]]
        sockets_info = f" sockets={entry['sockets']}" if entry["sockets"] else ""
        print(
            f"  - {entry['id']}: {entry['triangles']}/{budget} tris -> {entry['path']}{sockets_info}"
        )
    return manifest


if __name__ == "__main__":
    build_all()
