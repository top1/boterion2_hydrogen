"""Procedural low-poly Blender generators for Boy & Bot characters and enemies."""

from __future__ import annotations

import math
from pathlib import Path
import sys

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from common_style import (
    add_box,
    add_icosphere,
    add_prism,
    add_tapered_box,
    clear_scene,
    export_glb,
    get_or_create_material,
    join_and_finalize,
)


def _materials() -> dict[str, object]:
    return {
        "skin": get_or_create_material("Mat_BoySkin", "boy_skin", roughness=0.80, metallic=0.0),
        "orange": get_or_create_material("Mat_BoyJacket", "camp_orange", roughness=0.78, metallic=0.0),
        "coral": get_or_create_material("Mat_CampCoral", "camp_coral", roughness=0.75, metallic=0.0),
        "charcoal": get_or_create_material("Mat_Charcoal", "world_charcoal", roughness=0.85, metallic=0.1),
        "navy": get_or_create_material("Mat_Navy", "world_navy", roughness=0.82, metallic=0.1),
        "slate": get_or_create_material("Mat_Slate", "world_slate", roughness=0.80, metallic=0.1),
        "bot_dark": get_or_create_material("Mat_BotDark", "bot_dark", roughness=0.70, metallic=0.35),
        "bot_mid": get_or_create_material("Mat_BotMid", "bot_mid", roughness=0.68, metallic=0.25),
        "cyan_glow": get_or_create_material(
            "Mat_TechCyanGlow",
            "tech_cyan",
            roughness=0.30,
            metallic=0.0,
            emissive_key_or_hex="tech_cyan",
            emissive_strength=0.85,
        ),
        "danger_glow": get_or_create_material(
            "Mat_TechDangerGlow",
            "tech_danger",
            roughness=0.28,
            metallic=0.0,
            emissive_key_or_hex="tech_danger",
            emissive_strength=0.95,
        ),
    }


def build_boy_base(output_dir: Path) -> dict:
    """Generate boy_base.glb in Wind Waker / Link's Awakening toy diorama proportions."""
    clear_scene()
    m = _materials()
    parts = []

    # Boots and legs (left +X, right -X, toes forward -Y -> +Z in glTF)
    for side, sx in (("L", 0.10), ("R", -0.10)):
        parts.append(
            add_tapered_box(
                f"Boot_{side}",
                bottom_size=(0.12, 0.20),
                top_size=(0.11, 0.16),
                height=0.16,
                location=(sx, -0.02, 0.0),
                material=m["charcoal"],
            )
        )
        parts.append(
            add_prism(
                f"Leg_{side}",
                sides=6,
                radius_bottom=0.055,
                radius_top=0.06,
                height=0.26,
                location=(sx, 0.0, 0.16),
                material=m["navy"],
            )
        )

    # Flared adventure hoodie / tunic
    parts.append(
        add_tapered_box(
            "BoyTunic",
            bottom_size=(0.40, 0.30),
            top_size=(0.30, 0.24),
            height=0.42,
            location=(0.0, 0.0, 0.40),
            material=m["orange"],
        )
    )

    # Cozy coral scarf collar
    parts.append(
        add_prism(
            "BoyScarf",
            sides=8,
            radius_bottom=0.17,
            radius_top=0.14,
            height=0.09,
            location=(0.0, 0.0, 0.80),
            material=m["coral"],
        )
    )

    # Explorer backpack (+Y in Blender -> -Z in glTF) with cyan beacon charm
    parts.append(
        add_tapered_box(
            "BoyBackpack",
            bottom_size=(0.24, 0.14),
            top_size=(0.20, 0.12),
            height=0.28,
            location=(0.0, 0.18, 0.48),
            material=m["slate"],
        )
    )
    parts.append(
        add_box(
            "PackLantern",
            size=(0.08, 0.06, 0.08),
            location=(0.0, 0.25, 0.62),
            material=m["cyan_glow"],
        )
    )

    # Arms + hands
    for side, ax, tilt in (("L", 0.22, -0.18), ("R", -0.22, 0.18)):
        parts.append(
            add_prism(
                f"Arm_{side}",
                sides=6,
                radius_bottom=0.045,
                radius_top=0.055,
                height=0.26,
                location=(ax, 0.0, 0.52),
                rotation_euler=(0.0, tilt, 0.0),
                material=m["orange"],
            )
        )
        parts.append(
            add_icosphere(
                f"Hand_{side}",
                radius=0.05,
                subdivisions=1,
                location=(ax * 1.15, -0.02, 0.50),
                material=m["skin"],
            )
        )

    # Toy-proportioned head + eyes facing -Y (+Z in glTF)
    parts.append(
        add_icosphere(
            "BoyHead",
            radius=0.19,
            subdivisions=1,
            location=(0.0, 0.0, 1.03),
            scale=(1.02, 0.96, 1.04),
            material=m["skin"],
        )
    )
    for side, ex in (("L", 0.065), ("R", -0.065)):
        parts.append(
            add_box(
                f"BoyEye_{side}",
                size=(0.032, 0.025, 0.048),
                location=(ex, -0.165, 1.01),
                material=m["charcoal"],
            )
        )

    # Coral explorer cap + forward visor brim (-Y)
    parts.append(
        add_prism(
            "BoyCapDome",
            sides=8,
            radius_bottom=0.205,
            radius_top=0.11,
            height=0.18,
            location=(0.0, 0.02, 1.12),
            rotation_euler=(math.radians(10.0), 0.0, 0.0),
            material=m["coral"],
        )
    )
    parts.append(
        add_tapered_box(
            "BoyCapBrim",
            bottom_size=(0.24, 0.14),
            top_size=(0.20, 0.10),
            height=0.035,
            location=(0.0, -0.17, 1.11),
            material=m["coral"],
        )
    )

    root = join_and_finalize("boy_base", parts, center_xy=False, align_bottom_z=True)
    return export_glb("boy_base", output_dir, root)


def build_enemy_patrol(output_dir: Path) -> dict:
    """Generate enemy_patrol.glb (sleek Zone 1-2 quad-legged scout drone facing +Z)."""
    clear_scene()
    m = _materials()
    parts = []

    # 4 splayed articulated scout legs resting cleanly on z=0
    leg_specs = (
        ("FL", 0.24, -0.24, 0.36, -0.34),
        ("FR", -0.24, -0.24, -0.36, -0.34),
        ("BL", 0.24, 0.24, 0.36, 0.34),
        ("BR", -0.24, 0.24, -0.36, 0.34),
    )
    for tag, hip_x, hip_y, foot_x, foot_y in leg_specs:
        # Vertical lower shin touching z=0
        parts.append(
            add_prism(
                f"LegShin_{tag}",
                sides=5,
                radius_bottom=0.038,
                radius_top=0.055,
                height=0.34,
                location=(foot_x, foot_y, 0.0),
                material=m["charcoal"],
            )
        )
        # Angled upper thigh strut bridging foot top to chassis hip
        mid_x = (hip_x + foot_x) * 0.5
        mid_y = (hip_y + foot_y) * 0.5
        parts.append(
            add_box(
                f"LegHip_{tag}",
                size=(0.18, 0.08, 0.08),
                location=(mid_x, mid_y, 0.32),
                rotation_euler=(0.0, 0.0, math.atan2(foot_y - hip_y, foot_x - hip_x)),
                material=m["bot_dark"],
            )
        )

    # Central wedge carapace pointing forward (-Y in Blender -> +Z in glTF)
    parts.append(
        add_tapered_box(
            "PatrolHull",
            bottom_size=(0.48, 0.62),
            top_size=(0.34, 0.44),
            height=0.26,
            location=(0.0, 0.0, 0.30),
            material=m["navy"],
        )
    )
    # Forward nose prow (-Y)
    parts.append(
        add_tapered_box(
            "PatrolProw",
            bottom_size=(0.32, 0.22),
            top_size=(0.18, 0.14),
            height=0.16,
            location=(0.0, -0.34, 0.33),
            material=m["charcoal"],
        )
    )
    # Glowing crimson eye slit facing +Z (-Y in Blender)
    parts.append(
        add_box(
            "PatrolEyeSlit",
            size=(0.24, 0.04, 0.065),
            location=(0.0, -0.43, 0.39),
            material=m["danger_glow"],
        )
    )
    # Rear hazard dorsal fin (+Y in Blender -> -Z in glTF)
    parts.append(
        add_tapered_box(
            "PatrolFin",
            bottom_size=(0.06, 0.24),
            top_size=(0.03, 0.12),
            height=0.22,
            location=(0.0, 0.14, 0.56),
            material=m["coral"],
        )
    )

    root = join_and_finalize("enemy_patrol", parts, center_xy=False, align_bottom_z=True)
    return export_glb("enemy_patrol", output_dir, root)


def build_enemy_guardian(output_dir: Path) -> dict:
    """Generate enemy_guardian.glb (imposing Zone-3 armored sentinel facing +Z)."""
    clear_scene()
    m = _materials()
    parts = []

    # Heavy pillar legs & armored feet at z=0
    for side, lx in (("L", 0.26), ("R", -0.26)):
        parts.append(
            add_tapered_box(
                f"GuardFoot_{side}",
                bottom_size=(0.24, 0.32),
                top_size=(0.20, 0.24),
                height=0.18,
                location=(lx, -0.02, 0.0),
                material=m["charcoal"],
            )
        )
        parts.append(
            add_tapered_box(
                f"GuardLeg_{side}",
                bottom_size=(0.20, 0.22),
                top_size=(0.24, 0.24),
                height=0.42,
                location=(lx, 0.0, 0.18),
                material=m["bot_dark"],
            )
        )

    # Waist pelvis block
    parts.append(
        add_box(
            "GuardPelvis",
            size=(0.64, 0.34, 0.18),
            location=(0.0, 0.0, 0.56),
            material=m["charcoal"],
        )
    )

    # Broad heavy armored torso
    parts.append(
        add_tapered_box(
            "GuardTorso",
            bottom_size=(0.64, 0.42),
            top_size=(0.84, 0.54),
            height=0.68,
            location=(0.0, 0.0, 0.72),
            material=m["navy"],
        )
    )

    # Glowing chest core reactor facing -Y (+Z glTF)
    parts.append(
        add_box(
            "GuardChestCore",
            size=(0.26, 0.05, 0.14),
            location=(0.0, -0.26, 1.04),
            material=m["danger_glow"],
        )
    )

    # Massive shoulder pauldrons & twin forward shield-gauntlet arms
    for side, sx in (("L", 0.50), ("R", -0.50)):
        parts.append(
            add_tapered_box(
                f"GuardPauldron_{side}",
                bottom_size=(0.26, 0.40),
                top_size=(0.18, 0.30),
                height=0.28,
                location=(sx, 0.0, 1.20),
                material=m["coral"],
            )
        )
        parts.append(
            add_tapered_box(
                f"GuardArm_{side}",
                bottom_size=(0.20, 0.28),
                top_size=(0.22, 0.24),
                height=0.52,
                location=(sx * 1.04, -0.10, 0.68),
                material=m["bot_dark"],
            )
        )

    # Monolith head + glowing cyclops eye + twin horn crests
    parts.append(
        add_tapered_box(
            "GuardHead",
            bottom_size=(0.36, 0.32),
            top_size=(0.28, 0.26),
            height=0.34,
            location=(0.0, -0.04, 1.38),
            material=m["charcoal"],
        )
    )
    parts.append(
        add_box(
            "GuardCyclopsEye",
            size=(0.20, 0.05, 0.08),
            location=(0.0, -0.20, 1.50),
            material=m["danger_glow"],
        )
    )
    for side, hx in (("L", 0.14), ("R", -0.14)):
        parts.append(
            add_tapered_box(
                f"GuardHorn_{side}",
                bottom_size=(0.07, 0.12),
                top_size=(0.03, 0.05),
                height=0.22,
                location=(hx, 0.0, 1.68),
                material=m["coral"],
            )
        )

    root = join_and_finalize("enemy_guardian", parts, center_xy=False, align_bottom_z=True)
    return export_glb("enemy_guardian", output_dir, root)


def generate_all_character_assets(output_dir: str | Path) -> list[dict]:
    """Generate boy_base, enemy_patrol, and enemy_guardian."""
    out = Path(output_dir)
    return [
        build_boy_base(out),
        build_enemy_patrol(out),
        build_enemy_guardian(out),
    ]
