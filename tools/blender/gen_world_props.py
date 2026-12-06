"""Procedural low-poly Blender generators for Boy & Bot world props, loot, and campfire."""

from __future__ import annotations

import math
from pathlib import Path
import sys

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from common_style import (
    add_box,
    add_crystal,
    add_icosphere,
    add_prism,
    add_tapered_box,
    clear_scene,
    export_glb,
    get_mesh_bounds,
    get_or_create_material,
    join_and_finalize,
    shift_mesh_vertices,
)
from mathutils import Vector


def _materials() -> dict[str, object]:
    return {
        "charcoal": get_or_create_material("Mat_Charcoal", "world_charcoal", roughness=0.90, metallic=0.05),
        "navy": get_or_create_material("Mat_Navy", "world_navy", roughness=0.88, metallic=0.05),
        "slate": get_or_create_material("Mat_Slate", "world_slate", roughness=0.86, metallic=0.05),
        "mist": get_or_create_material("Mat_Mist", "world_mist", roughness=0.84, metallic=0.05),
        "bot_dark": get_or_create_material("Mat_BotDark", "bot_dark", roughness=0.74, metallic=0.30),
        "foliage": get_or_create_material("Mat_Foliage", "tech_emerald", roughness=0.84, metallic=0.0),
        "foliage_deep": get_or_create_material("Mat_FoliageDeep", "world_navy", roughness=0.86, metallic=0.0),
        "cyan_glow": get_or_create_material(
            "Mat_TechCyanGlow",
            "tech_cyan",
            roughness=0.25,
            metallic=0.0,
            emissive_key_or_hex="tech_cyan",
            emissive_strength=0.95,
        ),
        "flame_outer": get_or_create_material(
            "Mat_FlameOuter",
            "camp_coral",
            roughness=0.30,
            metallic=0.0,
            emissive_key_or_hex="camp_coral",
            emissive_strength=0.88,
        ),
        "flame_inner": get_or_create_material(
            "Mat_FlameInner",
            "camp_orange",
            roughness=0.25,
            metallic=0.0,
            emissive_key_or_hex="camp_orange",
            emissive_strength=0.98,
        ),
    }


def _seat_object_on_z0(obj) -> None:
    """Shift an object along +Z so its world-space bottom rests on z=0."""
    import bpy

    bpy.context.view_layer.update()
    mins, _ = get_mesh_bounds([obj])
    if abs(mins.z) > 1e-6:
        shift_mesh_vertices(obj, Vector((0.0, 0.0, -mins.z)))
        obj.location.z = 0.0


def build_prop_ruin(output_dir: Path) -> dict:
    """Generate prop_ruin.glb (broken ancient stone/tech ruin facing +Z)."""
    clear_scene()
    m = _materials()
    parts = []

    # Foundation plinth at z=0
    parts.append(
        add_tapered_box(
            "RuinPlinth",
            bottom_size=(1.20, 0.86),
            top_size=(1.10, 0.78),
            height=0.16,
            location=(0.0, 0.0, 0.0),
            material=m["navy"],
        )
    )
    # Tall broken pillar on left (+X)
    parts.append(
        add_tapered_box(
            "RuinPillarTall",
            bottom_size=(0.30, 0.30),
            top_size=(0.24, 0.24),
            height=1.22,
            location=(0.32, 0.04, 0.14),
            rotation_euler=(0.0, math.radians(-3.0), 0.0),
            material=m["slate"],
        )
    )
    # Angled broken cap on tall pillar
    parts.append(
        add_tapered_box(
            "RuinPillarCap",
            bottom_size=(0.26, 0.26),
            top_size=(0.14, 0.20),
            height=0.22,
            location=(0.33, 0.04, 1.32),
            rotation_euler=(math.radians(12.0), math.radians(-14.0), 0.0),
            material=m["mist"],
        )
    )
    # Glowing ancient cyan rune inlay on front (-Y -> +Z in glTF)
    parts.append(
        add_box(
            "RuinRuneStrip",
            size=(0.06, 0.03, 0.56),
            location=(0.32, -0.11, 0.44),
            material=m["cyan_glow"],
        )
    )
    # Shorter broken stump on right (-X)
    parts.append(
        add_tapered_box(
            "RuinPillarShort",
            bottom_size=(0.32, 0.32),
            top_size=(0.26, 0.26),
            height=0.68,
            location=(-0.32, -0.02, 0.14),
            material=m["slate"],
        )
    )
    # Fallen broken lintel resting diagonally across base
    parts.append(
        add_tapered_box(
            "RuinFallenBeam",
            bottom_size=(0.74, 0.22),
            top_size=(0.68, 0.18),
            height=0.18,
            location=(-0.05, -0.14, 0.22),
            rotation_euler=(0.0, math.radians(16.0), math.radians(-12.0)),
            material=m["mist"],
        )
    )

    root = join_and_finalize("prop_ruin", parts, center_xy=False, align_bottom_z=True)
    return export_glb("prop_ruin", output_dir, root)


def build_prop_tree(output_dir: Path) -> dict:
    """Generate prop_tree.glb (stylized low-poly Wind Waker conifer/moss tree)."""
    clear_scene()
    m = _materials()
    parts = []

    # Tapered trunk resting on z=0
    parts.append(
        add_prism(
            "TreeTrunk",
            sides=6,
            radius_bottom=0.20,
            radius_top=0.11,
            height=0.82,
            location=(0.0, 0.0, 0.0),
            material=m["charcoal"],
        )
    )
    # 3 root buttresses around base
    for i in range(3):
        ang = (2.0 * math.pi * i) / 3.0 + 0.3
        parts.append(
            add_tapered_box(
                f"TreeRoot_{i}",
                bottom_size=(0.14, 0.26),
                top_size=(0.08, 0.10),
                height=0.20,
                location=(math.cos(ang) * 0.16, math.sin(ang) * 0.16, 0.0),
                rotation_euler=(0.0, 0.0, ang + math.pi * 0.5),
                material=m["charcoal"],
            )
        )

    # 3 stacked stylized low-poly canopy cones
    tiers = (
        ("Lower", 0.72, 0.16, 0.80, (0.0, 0.0, 0.56), (0.04, -0.03, 0.0), m["foliage_deep"]),
        ("Mid", 0.58, 0.12, 0.76, (0.02, -0.01, 1.04), (-0.05, 0.04, 0.4), m["foliage"]),
        ("Top", 0.42, 0.0, 0.68, (-0.01, 0.01, 1.48), (0.04, 0.03, 0.8), m["foliage"]),
    )
    for tag, r_bot, r_top, h, loc, rot, mat in tiers:
        parts.append(
            add_prism(
                f"TreeCanopy_{tag}",
                sides=7,
                radius_bottom=r_bot,
                radius_top=r_top,
                height=h,
                location=loc,
                rotation_euler=rot,
                material=mat,
            )
        )

    root = join_and_finalize("prop_tree", parts, center_xy=False, align_bottom_z=True)
    return export_glb("prop_tree", output_dir, root)


def build_prop_rock(output_dir: Path) -> dict:
    """Generate prop_rock.glb (faceted low-poly boulder cluster seated cleanly at z=0)."""
    clear_scene()
    m = _materials()
    parts = []

    rock_specs = (
        ("MainRock", 0.48, (0.0, 0.0, 0.34), (1.10, 0.95, 0.82), 0.16, 101, m["slate"]),
        ("SideRockA", 0.30, (0.34, -0.18, 0.20), (0.95, 1.05, 0.76), 0.18, 202, m["mist"]),
        ("SideRockB", 0.24, (-0.32, 0.16, 0.17), (1.05, 0.85, 0.80), 0.15, 303, m["navy"]),
    )
    for name, radius, loc, scale, jitter, seed, mat in rock_specs:
        rock = add_icosphere(
            name,
            radius=radius,
            subdivisions=1,
            location=loc,
            scale=scale,
            jitter=jitter,
            seed=seed,
            material=mat,
        )
        # Keep each sub-boulder grounded on z=0
        import bpy

        bpy.ops.object.select_all(action="DESELECT")
        rock.select_set(True)
        bpy.context.view_layer.objects.active = rock
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        _seat_object_on_z0(rock)
        parts.append(rock)

    root = join_and_finalize("prop_rock", parts, center_xy=True, align_bottom_z=True)
    return export_glb("prop_rock", output_dir, root)


def build_loot_core(output_dir: Path) -> dict:
    """Generate loot_core.glb (pedestal cradle + glowing cyan energy core crystal)."""
    clear_scene()
    m = _materials()
    parts = []

    # Hexagonal pedestal cradle resting on z=0
    parts.append(
        add_prism(
            "CorePedestal",
            sides=6,
            radius_bottom=0.34,
            radius_top=0.26,
            height=0.18,
            location=(0.0, 0.0, 0.0),
            material=m["charcoal"],
        )
    )
    # 3 metallic containment prongs gripping the crystal
    for i in range(3):
        ang = (2.0 * math.pi * i) / 3.0 + math.pi / 6.0
        parts.append(
            add_tapered_box(
                f"CoreProng_{i}",
                bottom_size=(0.08, 0.08),
                top_size=(0.05, 0.05),
                height=0.24,
                location=(math.cos(ang) * 0.22, math.sin(ang) * 0.22, 0.14),
                rotation_euler=(0.0, -0.22, ang),
                material=m["bot_dark"],
            )
        )
    # Central glowing energy core crystal
    parts.append(
        add_crystal(
            "CoreCrystal",
            sides=6,
            radius=0.19,
            height=0.66,
            base_height_ratio=0.34,
            location=(0.0, 0.0, 0.14),
            material=m["cyan_glow"],
        )
    )

    root = join_and_finalize("loot_core", parts, center_xy=False, align_bottom_z=True)
    return export_glb("loot_core", output_dir, root)


def build_camp_fire(output_dir: Path) -> dict:
    """Generate camp_fire.glb (stone ring, crossed logs, and stylized warm low-poly flames)."""
    clear_scene()
    m = _materials()
    parts = []

    # Ash bed disk at z=0
    parts.append(
        add_prism(
            "AshBed",
            sides=8,
            radius_bottom=0.46,
            radius_top=0.40,
            height=0.05,
            location=(0.0, 0.0, 0.0),
            material=m["charcoal"],
        )
    )

    # Ring of 8 faceted hearth stones seated on z=0
    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0
        mat = m["bot_dark"] if i % 2 == 0 else m["mist"]
        parts.append(
            add_tapered_box(
                f"HearthStone_{i}",
                bottom_size=(0.24, 0.18),
                top_size=(0.18, 0.14),
                height=0.15 + (i % 2) * 0.03,
                location=(math.cos(ang) * 0.50, math.sin(ang) * 0.50, 0.0),
                rotation_euler=(0.0, 0.0, ang + math.pi * 0.5),
                material=mat,
            )
        )

    # 4 crossed firewood logs
    for i in range(4):
        ang = (2.0 * math.pi * i) / 4.0 + 0.35
        parts.append(
            add_prism(
                f"CampLog_{i}",
                sides=5,
                radius_bottom=0.06,
                radius_top=0.05,
                height=0.58,
                location=(math.cos(ang) * 0.30, math.sin(ang) * 0.30, 0.04),
                rotation_euler=(0.0, math.radians(-68.0), ang),
                material=m["navy"],
            )
        )

    # Layered stylized low-poly flame tongues
    parts.append(
        add_prism(
            "FlameOuterMain",
            sides=5,
            radius_bottom=0.20,
            radius_top=0.0,
            height=0.72,
            location=(0.0, 0.0, 0.12),
            material=m["flame_outer"],
        )
    )
    parts.append(
        add_prism(
            "FlameInnerCore",
            sides=5,
            radius_bottom=0.13,
            radius_top=0.0,
            height=0.54,
            location=(0.03, -0.02, 0.15),
            rotation_euler=(0.08, -0.08, 0.5),
            material=m["flame_inner"],
        )
    )
    parts.append(
        add_prism(
            "FlameSideTongue",
            sides=4,
            radius_bottom=0.10,
            radius_top=0.0,
            height=0.42,
            location=(-0.09, 0.05, 0.14),
            rotation_euler=(-0.12, 0.14, 0.2),
            material=m["flame_inner"],
        )
    )

    root = join_and_finalize("camp_fire", parts, center_xy=False, align_bottom_z=True)
    return export_glb("camp_fire", output_dir, root)


def generate_all_world_props(output_dir: str | Path) -> list[dict]:
    """Generate all 5 environment/camp prop assets."""
    out = Path(output_dir)
    return [
        build_prop_ruin(out),
        build_prop_tree(out),
        build_prop_rock(out),
        build_loot_core(out),
        build_camp_fire(out),
    ]
