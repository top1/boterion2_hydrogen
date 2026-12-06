"""Procedural low-poly Blender generators for Boy & Bot chassis and hardware modules."""

from __future__ import annotations

import math
from pathlib import Path
import sys

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from common_style import (
    REQUIRED_BOT_SOCKETS,
    add_box,
    add_crystal,
    add_icosphere,
    add_prism,
    add_tapered_box,
    clear_scene,
    create_empty_socket,
    export_glb,
    get_or_create_material,
    join_and_finalize,
)


def _materials() -> dict[str, object]:
    return {
        "bot_dark": get_or_create_material("Mat_BotDark", "bot_dark", roughness=0.72, metallic=0.35),
        "bot_mid": get_or_create_material("Mat_BotMid", "bot_mid", roughness=0.68, metallic=0.25),
        "bot_light": get_or_create_material("Mat_BotLight", "bot_light", roughness=0.58, metallic=0.30),
        "charcoal": get_or_create_material("Mat_Charcoal", "world_charcoal", roughness=0.88, metallic=0.10),
        "navy": get_or_create_material("Mat_Navy", "world_navy", roughness=0.80, metallic=0.15),
        "orange": get_or_create_material("Mat_CampOrange", "camp_orange", roughness=0.65, metallic=0.05),
        "coral": get_or_create_material("Mat_CampCoral", "camp_coral", roughness=0.65, metallic=0.05),
        "cyan_glow": get_or_create_material(
            "Mat_TechCyanGlow",
            "tech_cyan",
            roughness=0.30,
            metallic=0.0,
            emissive_key_or_hex="tech_cyan",
            emissive_strength=0.90,
        ),
        "emerald_glow": get_or_create_material(
            "Mat_TechEmeraldGlow",
            "tech_emerald",
            roughness=0.28,
            metallic=0.0,
            emissive_key_or_hex="tech_emerald",
            emissive_strength=0.85,
        ),
        "danger_glow": get_or_create_material(
            "Mat_TechDangerGlow",
            "tech_danger",
            roughness=0.30,
            metallic=0.0,
            emissive_key_or_hex="tech_danger",
            emissive_strength=0.90,
        ),
        "orange_glow": get_or_create_material(
            "Mat_OrangeGlow",
            "camp_orange",
            roughness=0.32,
            metallic=0.0,
            emissive_key_or_hex="camp_orange",
            emissive_strength=0.85,
        ),
    }


def build_bot_chassis(output_dir: Path) -> dict:
    """Generate bot_chassis.glb with all 4 required SOCKET_* Empty child nodes."""
    clear_scene()
    m = _materials()
    parts = []

    # Left (+X) and Right (-X) chunky caterpillar treads resting on z=0
    for side_name, sx in (("Left", 0.23), ("Right", -0.23)):
        parts.append(
            add_tapered_box(
                f"Tread_{side_name}",
                bottom_size=(0.15, 0.50),
                top_size=(0.14, 0.56),
                height=0.18,
                location=(sx, 0.0, 0.0),
                material=m["charcoal"],
            )
        )
        # Front and rear drive hubs
        for hub_name, hy in (("Front", -0.20), ("Rear", 0.20)):
            parts.append(
                add_prism(
                    f"Hub_{side_name}_{hub_name}",
                    sides=6,
                    radius_bottom=0.065,
                    radius_top=0.065,
                    height=0.17,
                    location=(sx - 0.085, hy, 0.09),
                    rotation_euler=(0.0, math.pi * 0.5, 0.0),
                    material=m["bot_dark"],
                )
            )

    # Lower axle chassis block
    parts.append(
        add_box(
            "AxleBlock",
            size=(0.36, 0.28, 0.12),
            location=(0.0, 0.0, 0.08),
            material=m["bot_dark"],
        )
    )

    # Main scrap-metal torso
    parts.append(
        add_tapered_box(
            "TorsoMain",
            bottom_size=(0.54, 0.44),
            top_size=(0.46, 0.38),
            height=0.46,
            location=(0.0, 0.0, 0.20),
            material=m["bot_mid"],
        )
    )

    # Front scrap bumper stripe (-Y in Blender -> +Z in glTF)
    parts.append(
        add_tapered_box(
            "FrontBumper",
            bottom_size=(0.48, 0.08),
            top_size=(0.46, 0.06),
            height=0.11,
            location=(0.0, -0.22, 0.21),
            material=m["orange"],
        )
    )

    # Chest core housing and glowing power bar on front (-Y)
    parts.append(
        add_box(
            "ChestFrame",
            size=(0.28, 0.05, 0.16),
            location=(0.0, -0.21, 0.40),
            material=m["navy"],
        )
    )
    parts.append(
        add_box(
            "ChestCoreGlow",
            size=(0.20, 0.03, 0.08),
            location=(0.0, -0.23, 0.44),
            material=m["cyan_glow"],
        )
    )

    # Shoulder socket housings (+X left, -X right)
    for side_name, sx in (("Left", 0.26), ("Right", -0.34)):
        parts.append(
            add_prism(
                f"ShoulderMount_{side_name}",
                sides=6,
                radius_bottom=0.09,
                radius_top=0.09,
                height=0.08,
                location=(sx, 0.0, 0.48),
                rotation_euler=(0.0, math.pi * 0.5, 0.0),
                material=m["bot_dark"],
            )
        )

    # Rear docking plate (+Y in Blender -> -Z in glTF)
    parts.append(
        add_box(
            "BackDockPlate",
            size=(0.30, 0.06, 0.24),
            location=(0.0, 0.20, 0.32),
            material=m["navy"],
        )
    )

    # Top deck trim + neck collar
    parts.append(
        add_prism(
            "NeckCollar",
            sides=8,
            radius_bottom=0.18,
            radius_top=0.15,
            height=0.10,
            location=(0.0, 0.0, 0.66),
            material=m["bot_light"],
        )
    )

    # Base Tier-0 mini faceplate so chassis alone reads clearly as facing +Z
    parts.append(
        add_box(
            "BaseVisorRim",
            size=(0.18, 0.06, 0.06),
            location=(0.0, -0.14, 0.68),
            material=m["charcoal"],
        )
    )
    for eye_name, ex in (("L", 0.045), ("R", -0.045)):
        parts.append(
            add_box(
                f"BaseEye_{eye_name}",
                size=(0.04, 0.02, 0.03),
                location=(ex, -0.165, 0.695),
                material=m["cyan_glow"],
            )
        )

    root = join_and_finalize("bot_chassis", parts, center_xy=False, align_bottom_z=True)

    # Exact socket Empty nodes as direct children of root object
    create_empty_socket("SOCKET_HEAD", (0.0, 0.0, 0.76), root)
    create_empty_socket("SOCKET_LEFT_ARM", (0.34, 0.0, 0.48), root)
    create_empty_socket("SOCKET_RIGHT_ARM", (-0.34, 0.0, 0.48), root)
    create_empty_socket("SOCKET_BACK", (0.0, 0.23, 0.42), root)

    return export_glb(
        "bot_chassis",
        output_dir,
        root,
        expected_sockets=REQUIRED_BOT_SOCKETS,
    )


def build_part_sensor_thermal(output_dir: Path) -> dict:
    """Generate part_sensor_thermal.glb (SOCKET_HEAD forward thermal visor unit)."""
    clear_scene()
    m = _materials()
    parts = []

    # Neck mounting collar at z=0
    parts.append(
        add_prism(
            "ThermalMount",
            sides=8,
            radius_bottom=0.14,
            radius_top=0.15,
            height=0.05,
            location=(0.0, 0.0, 0.0),
            material=m["bot_dark"],
        )
    )
    # Main blocky visor head
    parts.append(
        add_tapered_box(
            "ThermalHead",
            bottom_size=(0.34, 0.26),
            top_size=(0.30, 0.22),
            height=0.20,
            location=(0.0, -0.01, 0.05),
            material=m["bot_light"],
        )
    )
    # Recessed visor hood (-Y front)
    parts.append(
        add_box(
            "ThermalVisorRecess",
            size=(0.28, 0.05, 0.11),
            location=(0.0, -0.13, 0.09),
            material=m["charcoal"],
        )
    )
    # Dual glowing IR thermal optics
    for side, ex in (("L", 0.075), ("R", -0.075)):
        parts.append(
            add_prism(
                f"ThermalLens_{side}",
                sides=6,
                radius_bottom=0.045,
                radius_top=0.038,
                height=0.04,
                location=(ex, -0.14, 0.145),
                rotation_euler=(math.pi * 0.5, 0.0, 0.0),
                material=m["danger_glow"],
            )
        )
    # Side thermal fin ears
    for side, sx in (("L", 0.18), ("R", -0.18)):
        parts.append(
            add_tapered_box(
                f"ThermalEar_{side}",
                bottom_size=(0.04, 0.14),
                top_size=(0.03, 0.09),
                height=0.14,
                location=(sx, 0.0, 0.08),
                material=m["orange"],
            )
        )

    root = join_and_finalize("part_sensor_thermal", parts, center_xy=False, align_bottom_z=True)
    return export_glb("part_sensor_thermal", output_dir, root)


def build_part_sensor_material(output_dir: Path) -> dict:
    """Generate part_sensor_material.glb (SOCKET_HEAD top scanner dish & crystal probe)."""
    clear_scene()
    m = _materials()
    parts = []

    # Base collar clamp at z=0 (fits cleanly alongside/under thermal head)
    parts.append(
        add_prism(
            "MatMountRing",
            sides=8,
            radius_bottom=0.12,
            radius_top=0.12,
            height=0.04,
            location=(0.0, 0.0, 0.0),
            material=m["bot_dark"],
        )
    )
    # Offset dorsal mast rising behind/above any head visor
    parts.append(
        add_tapered_box(
            "ScannerMast",
            bottom_size=(0.07, 0.07),
            top_size=(0.05, 0.05),
            height=0.32,
            location=(0.14, 0.11, 0.03),
            material=m["bot_mid"],
        )
    )
    # Faceted radar dish tilted forward (-Y in Blender -> +Z glTF)
    parts.append(
        add_prism(
            "RadarDish",
            sides=8,
            radius_bottom=0.04,
            radius_top=0.14,
            height=0.08,
            location=(0.14, 0.04, 0.33),
            rotation_euler=(math.radians(70.0), 0.0, 0.0),
            material=m["bot_light"],
        )
    )
    # Glowing material-scanner crystal emitter inside dish
    parts.append(
        add_crystal(
            "ScannerCrystal",
            sides=6,
            radius=0.045,
            height=0.12,
            location=(0.14, 0.01, 0.35),
            rotation_euler=(math.radians(70.0), 0.0, 0.0),
            material=m["cyan_glow"],
        )
    )
    # Opposite side whip antenna + glowing beacon tip
    parts.append(
        add_prism(
            "ProbeAntenna",
            sides=4,
            radius_bottom=0.022,
            radius_top=0.012,
            height=0.40,
            location=(-0.14, 0.11, 0.03),
            material=m["bot_light"],
        )
    )
    parts.append(
        add_icosphere(
            "ProbeTip",
            radius=0.035,
            subdivisions=1,
            location=(-0.14, 0.11, 0.44),
            material=m["cyan_glow"],
        )
    )

    root = join_and_finalize("part_sensor_material", parts, center_xy=False, align_bottom_z=True)
    return export_glb("part_sensor_material", output_dir, root)


def build_part_cpu_tactical(output_dir: Path) -> dict:
    """Generate part_cpu_tactical.glb (SOCKET_BACK tactical co-processor backpack)."""
    clear_scene()
    m = _materials()
    parts = []

    # Mounting base at z=0 (extends slightly to +Y = back in glTF -Z)
    parts.append(
        add_box(
            "CpuMountFoot",
            size=(0.24, 0.12, 0.04),
            location=(0.0, 0.05, 0.0),
            material=m["bot_dark"],
        )
    )
    # Armored backpack chassis
    parts.append(
        add_tapered_box(
            "CpuBody",
            bottom_size=(0.32, 0.16),
            top_size=(0.28, 0.14),
            height=0.28,
            location=(0.0, 0.07, 0.04),
            material=m["navy"],
        )
    )
    # Heat-sink fins on top
    for i, fx in enumerate((-0.08, 0.0, 0.08)):
        parts.append(
            add_box(
                f"HeatFin_{i}",
                size=(0.035, 0.13, 0.07),
                location=(fx, 0.07, 0.32),
                material=m["bot_light"],
            )
        )
    # Glowing vertical tactical core strip on back face (+Y)
    parts.append(
        add_box(
            "CpuCoreGlow",
            size=(0.10, 0.03, 0.18),
            location=(0.0, 0.15, 0.09),
            material=m["cyan_glow"],
        )
    )
    # Twin tall tactical antennas rising above shoulder line
    for side, ax in (("L", 0.13), ("R", -0.13)):
        parts.append(
            add_prism(
                f"CpuAntenna_{side}",
                sides=4,
                radius_bottom=0.02,
                radius_top=0.01,
                height=0.26,
                location=(ax, 0.09, 0.30),
                material=m["bot_light"],
            )
        )
        parts.append(
            add_box(
                f"CpuAntennaTip_{side}",
                size=(0.035, 0.035, 0.04),
                location=(ax, 0.09, 0.55),
                material=m["orange_glow"],
            )
        )

    root = join_and_finalize("part_cpu_tactical", parts, center_xy=False, align_bottom_z=True)
    return export_glb("part_cpu_tactical", output_dir, root)


def build_part_module_shield(output_dir: Path) -> dict:
    """Generate part_module_shield.glb (SOCKET_LEFT_ARM energy shield emitter)."""
    clear_scene()
    m = _materials()
    parts = []

    # Shoulder clamp base at z=0
    parts.append(
        add_box(
            "ShieldBaseClamp",
            size=(0.14, 0.14, 0.06),
            location=(0.04, 0.0, 0.0),
            material=m["bot_dark"],
        )
    )
    # Outrigger arm extending toward +X (bot's left)
    parts.append(
        add_prism(
            "ShieldArmStrut",
            sides=6,
            radius_bottom=0.05,
            radius_top=0.045,
            height=0.14,
            location=(0.02, 0.0, 0.12),
            rotation_euler=(0.0, math.pi * 0.5, 0.0),
            material=m["bot_mid"],
        )
    )
    # Vertical emitter frame
    parts.append(
        add_tapered_box(
            "ShieldFrame",
            bottom_size=(0.06, 0.32),
            top_size=(0.06, 0.24),
            height=0.40,
            location=(0.15, -0.02, 0.02),
            rotation_euler=(0.0, 0.0, math.radians(-12.0)),
            material=m["bot_light"],
        )
    )
    # Glowing emerald energy buckler pane facing outward/forward
    parts.append(
        add_tapered_box(
            "ShieldEnergyPane",
            bottom_size=(0.04, 0.24),
            top_size=(0.04, 0.18),
            height=0.32,
            location=(0.175, -0.025, 0.06),
            rotation_euler=(0.0, 0.0, math.radians(-12.0)),
            material=m["emerald_glow"],
        )
    )

    root = join_and_finalize("part_module_shield", parts, center_xy=False, align_bottom_z=True)
    return export_glb("part_module_shield", output_dir, root)


def build_part_module_heavy_arm(output_dir: Path) -> dict:
    """Generate part_module_heavy_arm.glb (SOCKET_RIGHT_ARM heavy stun-claw arm)."""
    clear_scene()
    m = _materials()
    parts = []

    # Shoulder bracket base at z=0
    parts.append(
        add_box(
            "HeavyArmMount",
            size=(0.14, 0.14, 0.06),
            location=(-0.04, 0.0, 0.0),
            material=m["bot_dark"],
        )
    )
    # Heavy industrial orange shoulder pauldron
    parts.append(
        add_tapered_box(
            "HeavyPauldron",
            bottom_size=(0.20, 0.24),
            top_size=(0.15, 0.18),
            height=0.22,
            location=(-0.12, 0.0, 0.06),
            material=m["orange"],
        )
    )
    # Forward-reaching hydraulic forearm (-Y in Blender -> +Z in glTF)
    parts.append(
        add_prism(
            "HydraulicForearm",
            sides=6,
            radius_bottom=0.065,
            radius_top=0.055,
            height=0.32,
            location=(-0.13, -0.04, 0.10),
            rotation_euler=(math.pi * 0.5, 0.0, 0.0),
            material=m["bot_mid"],
        )
    )
    # Glowing stun-coil ring at wrist
    parts.append(
        add_prism(
            "StunCoilRing",
            sides=6,
            radius_bottom=0.072,
            radius_top=0.072,
            height=0.05,
            location=(-0.13, -0.28, 0.10),
            rotation_euler=(math.pi * 0.5, 0.0, 0.0),
            material=m["cyan_glow"],
        )
    )
    # Twin heavy metallic pincer jaws reaching forward
    for jaw_name, jx in (("Inner", -0.08), ("Outer", -0.18)):
        parts.append(
            add_tapered_box(
                f"ClawJaw_{jaw_name}",
                bottom_size=(0.04, 0.06),
                top_size=(0.025, 0.03),
                height=0.18,
                location=(jx, -0.33, 0.10),
                rotation_euler=(math.pi * 0.5, 0.0, 0.0),
                material=m["bot_light"],
            )
        )

    root = join_and_finalize("part_module_heavy_arm", parts, center_xy=False, align_bottom_z=True)
    return export_glb("part_module_heavy_arm", output_dir, root)


def generate_all_bot_assets(output_dir: str | Path) -> list[dict]:
    """Generate bot_chassis and all 5 modular bot hardware parts."""
    out = Path(output_dir)
    return [
        build_bot_chassis(out),
        build_part_sensor_thermal(out),
        build_part_sensor_material(out),
        build_part_cpu_tactical(out),
        build_part_module_shield(out),
        build_part_module_heavy_arm(out),
    ]
