"""Shared low-poly styling, palette, geometry helpers, and glTF export utilities for Boy & Bot.

Follows docs/SPEC.md Section 9:
- Scale: 1 Blender Unit = 1 Meter = 1 Three.js Unit
- Pivot: Bottom-center at (0, 0, 0); no vertex below y = 0 in exported glTF (z = 0 in Blender)
- Forward orientation: +Z in exported glTF (-Y in Blender when export_yup=True)
- Shading: Strict flat shading (no smooth normals), low-poly project palette materials
"""

from __future__ import annotations

import json
import math
import random
import struct
from pathlib import Path
from typing import Iterable, Sequence

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

# Project color palette from docs/SPEC.md Section 9 (plus warm organic accents for characters).
PALETTE: dict[str, str] = {
    # Camp / Warm
    "camp_orange": "#ff9f43",
    "camp_coral": "#ee5253",
    # Bot Metal
    "bot_dark": "#576574",
    "bot_mid": "#8395a7",
    "bot_light": "#c8d6e5",
    # Tech / Emissive
    "tech_cyan": "#00d2d3",
    "tech_emerald": "#1dd1a1",
    "tech_danger": "#ff6b6b",
    # World / Terrain
    "world_charcoal": "#222f3e",
    "world_navy": "#2e4053",
    "world_slate": "#4b6584",
    "world_mist": "#778ca3",
    # Warm diorama accent (for boy skin tone matching Wind Waker / Link's Awakening vibe)
    "boy_skin": "#ffbe76",
}

REQUIRED_BOT_SOCKETS: tuple[str, ...] = (
    "SOCKET_HEAD",
    "SOCKET_LEFT_ARM",
    "SOCKET_RIGHT_ARM",
    "SOCKET_BACK",
)

POLY_BUDGETS: dict[str, int] = {
    "bot_chassis": 1200,
    "part_sensor_thermal": 600,
    "part_sensor_material": 600,
    "part_cpu_tactical": 600,
    "part_module_shield": 600,
    "part_module_heavy_arm": 600,
    "boy_base": 1000,
    "enemy_patrol": 1000,
    "enemy_guardian": 1000,
    "prop_ruin": 400,
    "prop_tree": 400,
    "prop_rock": 400,
    "loot_core": 400,
    "camp_fire": 400,
}


def srgb_channel_to_linear(channel: float) -> float:
    """Convert a single sRGB channel [0, 1] to linear RGB."""
    if channel <= 0.04045:
        return channel / 12.92
    return ((channel + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_color: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    """Convert a #RRGGBB hex string into linear RGBA for Blender Principled BSDF."""
    cleaned = hex_color.lstrip("#")
    if len(cleaned) != 6:
        raise ValueError(f"Invalid hex color '{hex_color}'; expected #RRGGBB")
    r = srgb_channel_to_linear(int(cleaned[0:2], 16) / 255.0)
    g = srgb_channel_to_linear(int(cleaned[2:4], 16) / 255.0)
    b = srgb_channel_to_linear(int(cleaned[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def clear_scene() -> None:
    """Reset Blender to a clean empty scene with no lingering objects or materials."""
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_or_create_material(
    name: str,
    color_key_or_hex: str,
    *,
    roughness: float = 0.78,
    metallic: float = 0.0,
    emissive_key_or_hex: str | None = None,
    emissive_strength: float = 0.0,
) -> bpy.types.Material:
    """Return an existing material or create a flat-friendly PBR material from the palette."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    hex_color = PALETTE.get(color_key_or_hex, color_key_or_hex)
    rgba = hex_to_linear_rgba(hex_color)

    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True

    nodes = mat.node_tree.nodes
    bsdf = nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")

    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic

    if emissive_key_or_hex is not None and emissive_strength > 0.0:
        em_hex = PALETTE.get(emissive_key_or_hex, emissive_key_or_hex)
        em_rgba = hex_to_linear_rgba(em_hex)
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = em_rgba
        if "Emission Strength" in bsdf.inputs:
            # Keep emissive factor within [0, 1] for strict glTF 2.0 compliance.
            bsdf.inputs["Emission Strength"].default_value = min(max(emissive_strength, 0.0), 1.0)

    return mat


def _link_object(obj: bpy.types.Object) -> bpy.types.Object:
    bpy.context.collection.objects.link(obj)
    return obj


def _assign_material(obj: bpy.types.Object, material: bpy.types.Material) -> None:
    mesh = obj.data
    assert isinstance(mesh, bpy.types.Mesh)
    mesh.materials.clear()
    mesh.materials.append(material)
    for poly in mesh.polygons:
        poly.material_index = 0
        poly.use_smooth = False


def _create_bmesh_object(
    name: str,
    bm: bmesh.types.BMesh,
    material: bpy.types.Material,
    location: Sequence[float] = (0.0, 0.0, 0.0),
    rotation_euler: Sequence[float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    for face in bm.faces:
        face.smooth = False
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(f"{name}_mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = Vector(location)
    obj.rotation_euler = Euler(rotation_euler, "XYZ")
    _assign_material(obj, material)
    return _link_object(obj)


def add_tapered_box(
    name: str,
    bottom_size: tuple[float, float],
    top_size: tuple[float, float],
    height: float,
    *,
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rotation_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
    material: bpy.types.Material,
) -> bpy.types.Object:
    """Create a tapered rectangular prism with its local base resting at z=0."""
    bw, bd = bottom_size[0] * 0.5, bottom_size[1] * 0.5
    tw, td = top_size[0] * 0.5, top_size[1] * 0.5

    bm = bmesh.new()
    v0 = bm.verts.new((-bw, -bd, 0.0))
    v1 = bm.verts.new((bw, -bd, 0.0))
    v2 = bm.verts.new((bw, bd, 0.0))
    v3 = bm.verts.new((-bw, bd, 0.0))
    v4 = bm.verts.new((-tw, -td, height))
    v5 = bm.verts.new((tw, -td, height))
    v6 = bm.verts.new((tw, td, height))
    v7 = bm.verts.new((-tw, td, height))

    bm.faces.new((v3, v2, v1, v0))  # bottom
    bm.faces.new((v4, v5, v6, v7))  # top
    bm.faces.new((v0, v1, v5, v4))  # front (-Y in Blender -> +Z in glTF)
    bm.faces.new((v1, v2, v6, v5))  # +X
    bm.faces.new((v2, v3, v7, v6))  # back (+Y in Blender -> -Z in glTF)
    bm.faces.new((v3, v0, v4, v7))  # -X

    return _create_bmesh_object(name, bm, material, location=location, rotation_euler=rotation_euler)


def add_box(
    name: str,
    size: tuple[float, float, float],
    *,
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rotation_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
    material: bpy.types.Material,
) -> bpy.types.Object:
    """Create an axis-aligned box with its local base resting at z=0."""
    return add_tapered_box(
        name,
        bottom_size=(size[0], size[1]),
        top_size=(size[0], size[1]),
        height=size[2],
        location=location,
        rotation_euler=rotation_euler,
        material=material,
    )


def add_prism(
    name: str,
    sides: int,
    radius_bottom: float,
    radius_top: float,
    height: float,
    *,
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rotation_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
    material: bpy.types.Material,
    angle_offset: float = 0.0,
) -> bpy.types.Object:
    """Create a low-poly cylinder, frustum, or cone with its local base at z=0."""
    bm = bmesh.new()
    bottom_verts: list[bmesh.types.BMVert] = []
    top_verts: list[bmesh.types.BMVert] = []

    for i in range(sides):
        theta = angle_offset + (2.0 * math.pi * i) / sides
        c, s = math.cos(theta), math.sin(theta)
        bottom_verts.append(bm.verts.new((radius_bottom * c, radius_bottom * s, 0.0)))
        if radius_top > 1e-5:
            top_verts.append(bm.verts.new((radius_top * c, radius_top * s, height)))

    bm.faces.new(list(reversed(bottom_verts)))

    if radius_top > 1e-5:
        bm.faces.new(top_verts)
        for i in range(sides):
            nxt = (i + 1) % sides
            bm.faces.new((bottom_verts[i], bottom_verts[nxt], top_verts[nxt], top_verts[i]))
    else:
        apex = bm.verts.new((0.0, 0.0, height))
        for i in range(sides):
            nxt = (i + 1) % sides
            bm.faces.new((bottom_verts[i], bottom_verts[nxt], apex))

    return _create_bmesh_object(name, bm, material, location=location, rotation_euler=rotation_euler)


def add_icosphere(
    name: str,
    radius: float,
    *,
    subdivisions: int = 1,
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rotation_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    jitter: float = 0.0,
    seed: int = 1,
    material: bpy.types.Material,
) -> bpy.types.Object:
    """Create a flat-shaded icosphere (optionally squashed or deterministically faceted)."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius)

    if jitter > 0.0:
        rng = random.Random(seed)
        for v in bm.verts:
            factor = 1.0 + rng.uniform(-jitter, jitter)
            v.co.x *= factor
            v.co.y *= factor
            v.co.z *= factor

    for v in bm.verts:
        v.co.x *= scale[0]
        v.co.y *= scale[1]
        v.co.z *= scale[2]

    return _create_bmesh_object(name, bm, material, location=location, rotation_euler=rotation_euler)


def add_crystal(
    name: str,
    sides: int,
    radius: float,
    height: float,
    *,
    base_height_ratio: float = 0.35,
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rotation_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
    material: bpy.types.Material,
) -> bpy.types.Object:
    """Create a faceted double-pyramid crystal with bottom apex at z=0."""
    bm = bmesh.new()
    mid_z = height * base_height_ratio
    bottom_apex = bm.verts.new((0.0, 0.0, 0.0))
    top_apex = bm.verts.new((0.0, 0.0, height))
    ring: list[bmesh.types.BMVert] = []
    for i in range(sides):
        theta = (2.0 * math.pi * i) / sides
        ring.append(bm.verts.new((radius * math.cos(theta), radius * math.sin(theta), mid_z)))

    for i in range(sides):
        nxt = (i + 1) % sides
        bm.faces.new((bottom_apex, ring[nxt], ring[i]))
        bm.faces.new((ring[i], ring[nxt], top_apex))

    return _create_bmesh_object(name, bm, material, location=location, rotation_euler=rotation_euler)


def create_empty_socket(
    name: str,
    location: tuple[float, float, float],
    parent: bpy.types.Object,
) -> bpy.types.Object:
    """Create an Empty socket node directly parented to the root object."""
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = "PLAIN_AXES"
    empty.empty_display_size = 0.14
    empty.parent = parent
    empty.location = Vector(location)
    return _link_object(empty)


def enforce_flat_shading(obj: bpy.types.Object) -> None:
    """Ensure every face on a mesh is flat-shaded and clear any custom split normals."""
    if obj.type != "MESH":
        return
    mesh = obj.data
    assert isinstance(mesh, bpy.types.Mesh)

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    if getattr(mesh, "has_custom_normals", False):
        try:
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
        except RuntimeError:
            pass

    for poly in mesh.polygons:
        poly.use_smooth = False
    mesh.update()


def triangulate_mesh_object(obj: bpy.types.Object) -> None:
    """Triangulate all polygons in a mesh object and keep flat shading intact."""
    if obj.type != "MESH":
        return
    mesh = obj.data
    assert isinstance(mesh, bpy.types.Mesh)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    for face in bm.faces:
        face.smooth = False
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(mesh)
    bm.free()
    enforce_flat_shading(obj)


def get_mesh_bounds(objects: Iterable[bpy.types.Object]) -> tuple[Vector, Vector]:
    """Compute world-space min/max bounding corners across all vertices of mesh objects."""
    mins = Vector((float("inf"), float("inf"), float("inf")))
    maxs = Vector((float("-inf"), float("-inf"), float("-inf")))
    found = False

    for obj in objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        assert isinstance(mesh, bpy.types.Mesh)
        mat_world = obj.matrix_world
        for v in mesh.vertices:
            world_co = mat_world @ v.co
            mins.x = min(mins.x, world_co.x)
            mins.y = min(mins.y, world_co.y)
            mins.z = min(mins.z, world_co.z)
            maxs.x = max(maxs.x, world_co.x)
            maxs.y = max(maxs.y, world_co.y)
            maxs.z = max(maxs.z, world_co.z)
            found = True

    if not found:
        return Vector((0.0, 0.0, 0.0)), Vector((0.0, 0.0, 0.0))
    return mins, maxs


def shift_mesh_vertices(obj: bpy.types.Object, offset: Vector) -> None:
    """Translate raw mesh vertices in local space so the object origin remains at (0, 0, 0)."""
    if obj.type != "MESH":
        return
    mesh = obj.data
    assert isinstance(mesh, bpy.types.Mesh)
    for v in mesh.vertices:
        v.co += offset
    mesh.update()


def join_and_finalize(
    root_name: str,
    mesh_objects: Sequence[bpy.types.Object],
    *,
    center_xy: bool = False,
    align_bottom_z: bool = True,
) -> bpy.types.Object:
    """Join parts into a single flat-shaded, triangulated mesh object pivoted at (0, 0, 0)."""
    if not mesh_objects:
        raise ValueError(f"No mesh objects supplied for '{root_name}'")

    bpy.ops.object.select_all(action="DESELECT")
    for obj in mesh_objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_objects[0]

    if len(mesh_objects) > 1:
        bpy.ops.object.join()

    root = bpy.context.view_layer.objects.active
    assert root is not None
    root.name = root_name
    if isinstance(root.data, bpy.types.Mesh):
        root.data.name = f"{root_name}_mesh"

    # Bake object transforms into vertex coordinates so root node sits at identity (0, 0, 0).
    bpy.ops.object.select_all(action="DESELECT")
    root.select_set(True)
    bpy.context.view_layer.objects.active = root
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    triangulate_mesh_object(root)

    mins, maxs = get_mesh_bounds([root])
    dx = -((mins.x + maxs.x) * 0.5) if center_xy else 0.0
    dy = -((mins.y + maxs.y) * 0.5) if center_xy else 0.0
    dz = -mins.z if align_bottom_z else 0.0
    if abs(dx) > 1e-6 or abs(dy) > 1e-6 or abs(dz) > 1e-6:
        shift_mesh_vertices(root, Vector((dx, dy, dz)))

    return root


def count_mesh_triangles(obj: bpy.types.Object) -> int:
    """Count exact triangles on a Blender mesh object."""
    if obj.type != "MESH":
        return 0
    mesh = obj.data
    assert isinstance(mesh, bpy.types.Mesh)
    mesh.calc_loop_triangles()
    return len(mesh.loop_triangles)


def read_glb_json(filepath: str | Path) -> dict:
    """Read and parse the JSON chunk of a binary .glb file."""
    raw = Path(filepath).read_bytes()
    if len(raw) < 20:
        raise ValueError(f"GLB '{filepath}' is too short ({len(raw)} bytes)")
    magic, version, total_length = struct.unpack("<III", raw[:12])
    if magic != 0x46546C67:
        raise ValueError(f"GLB '{filepath}' has invalid magic header: {hex(magic)}")
    if version != 2:
        raise ValueError(f"GLB '{filepath}' has unsupported glTF version: {version}")
    if total_length != len(raw):
        raise ValueError(f"GLB '{filepath}' header length {total_length} != file size {len(raw)}")

    chunk_len, chunk_type = struct.unpack("<II", raw[12:20])
    if chunk_type != 0x4E4F534A:
        raise ValueError(f"GLB '{filepath}' first chunk is not JSON")
    json_bytes = raw[20 : 20 + chunk_len]
    return json.loads(json_bytes.decode("utf-8"))


def _node_matrix(node: dict) -> Matrix:
    if "matrix" in node:
        m = node["matrix"]
        return Matrix((
            (m[0], m[4], m[8], m[12]),
            (m[1], m[5], m[9], m[13]),
            (m[2], m[6], m[10], m[14]),
            (m[3], m[7], m[11], m[15]),
        ))
    mat = Matrix.Identity(4)
    if "translation" in node:
        mat = mat @ Matrix.Translation(Vector(node["translation"]))
    if "rotation" in node:
        from mathutils import Quaternion

        q = node["rotation"]  # glTF is (x, y, z, w); Blender Quaternion is (w, x, y, z)
        mat = mat @ Quaternion((q[3], q[0], q[1], q[2])).to_matrix().to_4x4()
    if "scale" in node:
        s = node["scale"]
        mat = mat @ Matrix.Diagonal((s[0], s[1], s[2], 1.0))
    return mat


def inspect_glb_metrics(filepath: str | Path) -> dict:
    """Inspect real triangle count, world-space Y min/max bounds, and node hierarchy of a .glb."""
    gltf = read_glb_json(filepath)
    nodes = gltf.get("nodes", [])
    meshes = gltf.get("meshes", [])
    accessors = gltf.get("accessors", [])

    total_triangles = 0
    for mesh in meshes:
        for prim in mesh.get("primitives", []):
            if "indices" in prim:
                acc = accessors[prim["indices"]]
                total_triangles += int(acc["count"]) // 3
            else:
                pos_idx = prim.get("attributes", {}).get("POSITION")
                if pos_idx is not None:
                    total_triangles += int(accessors[pos_idx]["count"]) // 3

    min_y = float("inf")
    max_y = float("-inf")
    scenes = gltf.get("scenes", [])
    root_indices = scenes[gltf.get("scene", 0)].get("nodes", []) if scenes else list(range(len(nodes)))

    def walk(node_idx: int, parent_mat: Matrix) -> None:
        nonlocal min_y, max_y
        node = nodes[node_idx]
        world_mat = parent_mat @ _node_matrix(node)
        if "mesh" in node:
            mesh = meshes[node["mesh"]]
            for prim in mesh.get("primitives", []):
                pos_idx = prim.get("attributes", {}).get("POSITION")
                if pos_idx is None:
                    continue
                acc = accessors[pos_idx]
                acc_min = acc.get("min")
                acc_max = acc.get("max")
                if acc_min and acc_max:
                    for cx in (acc_min[0], acc_max[0]):
                        for cy in (acc_min[1], acc_max[1]):
                            for cz in (acc_min[2], acc_max[2]):
                                corner = world_mat @ Vector((cx, cy, cz))
                                min_y = min(min_y, corner.y)
                                max_y = max(max_y, corner.y)
        for child_idx in node.get("children", []):
            walk(child_idx, world_mat)

    for root_idx in root_indices:
        walk(root_idx, Matrix.Identity(4))

    if min_y == float("inf"):
        min_y = 0.0
        max_y = 0.0

    node_names = [n.get("name", "") for n in nodes]
    return {
        "triangles": total_triangles,
        "min_y": min_y,
        "max_y": max_y,
        "node_names": node_names,
        "nodes": nodes,
        "scenes": scenes,
    }


def export_glb(
    asset_id: str,
    output_dir: str | Path,
    root_obj: bpy.types.Object,
    *,
    max_tris: int | None = None,
    expected_sockets: Sequence[str] = (),
) -> dict:
    """Export the current asset scene to <output_dir>/<asset_id>.glb and validate invariants."""
    out_dir = Path(output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / f"{asset_id}.glb"

    # Ensure root and children are selected cleanly
    bpy.ops.object.select_all(action="DESELECT")
    root_obj.select_set(True)
    for child in root_obj.children_recursive:
        child.select_set(True)
    bpy.context.view_layer.objects.active = root_obj

    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_normals=True,
        export_tangents=False,
        export_texcoords=False,
        export_animations=False,
    )

    metrics = inspect_glb_metrics(out_path)
    triangles = int(metrics["triangles"])
    min_y = float(metrics["min_y"])
    node_names = set(metrics["node_names"])

    budget = max_tris if max_tris is not None else POLY_BUDGETS.get(asset_id)
    if budget is not None and triangles > budget:
        raise RuntimeError(
            f"Asset '{asset_id}' exceeds poly budget: {triangles} tris > {budget} max"
        )
    if min_y < -0.001:
        raise RuntimeError(
            f"Asset '{asset_id}' violates floor pivot contract: min_y={min_y:.5f} < 0"
        )
    missing_sockets = [s for s in expected_sockets if s not in node_names]
    if missing_sockets:
        raise RuntimeError(
            f"Asset '{asset_id}' missing required sockets in exported glTF: {missing_sockets}"
        )

    return {
        "id": asset_id,
        "path": f"/assets/models/{asset_id}.glb",
        "triangles": triangles,
        "sockets": list(expected_sockets),
    }
