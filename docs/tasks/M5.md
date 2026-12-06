# Task M5: 3D-Asset-Pipeline (Blender Python-CLI / MCP → `.glb`)

- **Abhängigkeiten:** `M0` (Asset-Vertrag aus `docs/SPEC.md` §9)
- **Parallelisierbar:** Ja (komplett unabhängig von `M1`–`M4`)

---

## Ziel

Eine vollständig reproduzierbare Low-Poly-3D-Asset-Pipeline über Blender (ausführbar per Blender-Python-CLI oder Blender-MCP), die alle Basis-`.glb`-Modelle inklusive der Pflicht-Sockets erzeugt, validiert und ins Manifest schreibt – plus ein Normalisierungs-Skript für spätere lokale Image-to-3D-Meshes.

---

## Zu erstellende Dateien

- `tools/blender/common_style.py`
- `tools/blender/gen_bot_parts.py`
- `tools/blender/gen_world_props.py`
- `tools/blender/gen_characters.py`
- `tools/blender/build_all.py` (Master-Skript: generiert alle `.glb`s + `public/assets/models/assets.manifest.json`)
- `tools/blender/normalize_external.py` (Pipeline-Hook für zukünftige Image-to-3D-Dateien: Import → Decimate → 1m-Scale → Pivot auf Boden → Flat-Shading → Export)
- `public/assets/models/assets.manifest.json` + alle erzeugten `.glb`-Dateien
- `tests/assets/manifest.test.ts`

---

## Anforderungen

1. **Strikte Einhaltung von `docs/SPEC.md` §9:**
   - Maßstab `1 Blender Unit = 1 Meter`.
   - Pivot exakt unten mittig auf `(0, 0, 0)` (kein Vertex unter `y/z = 0`).
   - Vorderseite zeigt im exportierten glTF auf `+Z`.
   - Flat-Shading auf allen Faces, Projekt-Farbpalette, Poly-Budgets eingehalten.
2. **Pflicht-Assets (`public/assets/models/`):**
   - `bot_chassis.glb` (**muss** die 4 `Empty`-Nodes `SOCKET_HEAD`, `SOCKET_LEFT_ARM`, `SOCKET_RIGHT_ARM`, `SOCKET_BACK` enthalten!)
   - `part_sensor_thermal.glb`, `part_sensor_material.glb`, `part_cpu_tactical.glb`, `part_module_shield.glb`, `part_module_heavy_arm.glb`
   - `boy_base.glb`
   - `enemy_patrol.glb`, `enemy_guardian.glb`
   - `prop_ruin.glb`, `prop_tree.glb`, `prop_rock.glb`, `loot_core.glb`, `camp_fire.glb`
3. **Manifest-Generierung (`assets.manifest.json`):**
   - Enthält pro Asset: `{ id, path, triangles, sockets: string[] }`.
4. **Automatischer Asset-Test (`tests/assets/manifest.test.ts`):**
   - Prüft, dass alle 14 Pflicht-Assets im Manifest stehen, physisch als `.glb` existieren, unter ihrem Poly-Budget liegen und `bot_chassis.glb` alle 4 Pflicht-Sockets deklariert.

---

## Abnahmekriterien (Gate)

- [ ] `blender --background --python tools/blender/build_all.py` (oder äquivalenter MCP-Durchlauf) läuft mit Exit-Code `0` durch.
- [ ] `tests/assets/manifest.test.ts` ist grün.
- [ ] In `M4` (`npm run verify:visual`) werden die echten `.glb`-Modelle geladen und auf `bot_closeup.png` sind Chassis + montierte Module sichtbar.