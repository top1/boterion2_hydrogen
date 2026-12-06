"""Normalization pipeline hook for external / Image-to-3D meshes.

Pipeline:
    Import -> Join -> Optional Z-Rotation -> Decimate -> 1m Scale -> Pivot at (0, 0, 0) -> Flat-Shading -> Export GLB

Usage:
    blender --background --python tools/blender/normalize_external.py -- \
        --input raw_mesh.glb --output public/assets/models/custom.glb \
        --target-tris 400 --target-height 1.0 --rotate-z-deg 0
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import sys

sys.dont_write_bytecode = True

import bpy
from mathutils import Vector

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from common_style import (
    clear_scene,
    count_mesh_triangles,
    enforce_flat_shading,
    export_glb,
    get_mesh_bounds,
    shift_mesh_vertices,
    triangulate_mesh_object,
)


def _import_mesh_file(input_path: Path) -> None:
    ext = input_path.suffix.lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=str(input_path))
    elif ext == ".obj":
        bpy.ops.wm.obj_import(filepath=str(input_path))
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(input_path))
    elif ext == ".stl":
        bpy.ops.wm.stl_import(filepath=str(input_path))
    elif ext == ".ply":
        bpy.ops.wm.ply_import(filepath=str(input_path))
    else:
        raise ValueError(f"Unsupported input mesh format '{ext}' for '{input_path}'")


def normalize_mesh_file(
    input_path: Path,
    output_path: Path,
    *,
    target_tris: int = 400,
    target_height: float = 1.0,
    rotate_z_deg: float = 0.0,
    asset_id: str | None = None,
) -> dict:
    """Import an external mesh, normalize scale/pivot/polycount/flat-shading, and export as .glb."""
    if not input_path.exists():
        raise FileNotFoundError(f"Input file does not exist: {input_path}")
    if target_tris <= 0:
        raise ValueError(f"target_tris must be positive, got {target_tris}")
    if target_height <= 0.0:
        raise ValueError(f"target_height must be positive, got {target_height}")

    clear_scene()
    _import_mesh_file(input_path)

    mesh_objects = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if not mesh_objects:
        raise RuntimeError(f"No mesh objects found in '{input_path}'")

    # Unparent and apply transforms before joining
    bpy.ops.object.select_all(action="DESELECT")
    for obj in mesh_objects:
        obj.parent = None
        obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_objects[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    if len(mesh_objects) > 1:
        bpy.ops.object.join()

    root = bpy.context.view_layer.objects.active
    assert root is not None
    final_id = asset_id or output_path.stem
    root.name = final_id

    if abs(rotate_z_deg) > 1e-6:
        root.rotation_euler = (0.0, 0.0, math.radians(rotate_z_deg))
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    # Decimate if above triangle target (with refinement pass if collapse stops slightly high)
    for attempt in range(2):
        current_tris = count_mesh_triangles(root)
        if current_tris <= target_tris:
            break
        decimate = root.modifiers.new(name=f"NormalizeDecimate_{attempt}", type="DECIMATE")
        decimate.decimate_type = "COLLAPSE"
        safety = 0.95 if attempt == 0 else 0.85
        decimate.ratio = max(0.01, min(1.0, (float(target_tris) * safety) / float(current_tris)))
        decimate.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=decimate.name)

    # Scale uniformly so bounding height (or max extent if flat) matches target_height
    mins, maxs = get_mesh_bounds([root])
    extent = maxs - mins
    ref_dim = extent.z if extent.z > 1e-5 else max(extent.x, extent.y, extent.z)
    if ref_dim > 1e-5:
        scale_factor = target_height / ref_dim
        root.scale = (scale_factor, scale_factor, scale_factor)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # Triangulate and enforce strict flat shading
    triangulate_mesh_object(root)
    enforce_flat_shading(root)

    # Move pivot cleanly to bottom-center (0, 0, 0)
    mins, maxs = get_mesh_bounds([root])
    shift = Vector((
        -(mins.x + maxs.x) * 0.5,
        -(mins.y + maxs.y) * 0.5,
        -mins.z,
    ))
    shift_mesh_vertices(root, shift)

    # Export using shared helper (also validates min_y >= 0 and budget)
    output_dir = output_path.parent
    result = export_glb(final_id, output_dir, root, max_tris=max(target_tris, count_mesh_triangles(root)))
    exported_default = output_dir / f"{final_id}.glb"
    if exported_default.resolve() != output_path.resolve():
        output_path.parent.mkdir(parents=True, exist_ok=True)
        exported_default.replace(output_path)
    result["path"] = f"/assets/models/{output_path.name}"
    return result


def _parse_args(argv: list[str]) -> argparse.Namespace:
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Normalize external 3D asset for Boy & Bot.")
    parser.add_argument("--input", required=True, help="Path to source .glb/.obj/.fbx/.stl/.ply")
    parser.add_argument("--output", required=True, help="Output .glb path")
    parser.add_argument("--target-tris", type=int, default=400, help="Maximum triangle count")
    parser.add_argument("--target-height", type=float, default=1.0, help="Target height in meters")
    parser.add_argument("--rotate-z-deg", type=float, default=0.0, help="Z rotation in degrees")
    parser.add_argument("--asset-id", default=None, help="Optional asset ID override")
    return parser.parse_args(argv)


if __name__ == "__main__":
    args = _parse_args(sys.argv)
    summary = normalize_mesh_file(
        Path(args.input),
        Path(args.output),
        target_tris=args.target_tris,
        target_height=args.target_height,
        rotate_z_deg=args.rotate_z_deg,
        asset_id=args.asset_id,
    )
    print(json.dumps(summary))
