# Benchmark Log – Boy & Bot

Protokoll über alle drei Ausführungswellen (`M0` → `M1–M5` → `M6`).

## Übersicht pro Meilenstein

| Meilenstein | Welle | Modus / Worker | Fix-Zyklen (`npm run verify` / Gate) | Merge- / Contract-Probleme | Status |
|---|---|---|---|---|---|
| **M0** Fundament & Contracts | Welle 0 | Single-Agent (Orchestrator) | **0** (1. Lauf grün in 4,66 s) | Keine; `src/contracts/` eingefroren (`309c06b`) | Grün |
| **M1** 2D-Welt & Navigation | Welle 1 | `Worker-Core` (`feat/wave1-core`) | **0** (1. Lauf grün) | Keine; strikt auf `src/core/**` + `tests/core/**` | Grün |
| **M2** Bot-API, DSL & Nacht-Sim | Welle 1 | `Worker-Core` (`feat/wave1-core`) | **2** (4 Durchläufe gesamt: 2× Test-Skript-Priorität / `collectNearest`-Verfeinerung gefixt, 2× grün) | `tools/sim-smoke.ts` zentral im Merge-Gate ergänzt (Signature-Fix `placeBeacon(world, pos, { id, label })`) | Grün |
| **M3** Lokale KI & Chronist | Welle 1 | `Worker-AI` (`feat/wave1-ai`) | **1** (3 Läufe nach Impl.: 1× TS-Typfehler in `llm-client.ts` gefixt, danach grün) | Keine; `validate` per Dependency Injection, `tools/ai-playtest.ts` zentral im Merge-Gate ergänzt | Grün |
| **M4** 3D-Viewer & Nacht-Replay | Welle 1 | `Worker-Render` (`feat/wave1-render`) | **1** (Manifest-Probe ohne `Accept`-Header gegen Vite-404-Console-Errors, Z-Fighting & Shield-Torus-Ausrichtung gefixt) | Keine Contract-Brüche; `bot-rig.ts` und `world-mesh.ts` um `waitForAssetUpgrades()` + koaxiale `.glb`-Head-Montage erweitert | Grün |
| **M5** Blender-`.glb`-Pipeline | Welle 1 | `Worker-Assets` (`feat/wave1-assets`) | **0** (alle Blender-Builds & `npm run verify` Läufe sofort grün) | Keine; alle 14 `.glb`-Assets (Blender 5.2.2 LTS) mit Pflicht-`SOCKET_*`-Empties und `AssetsManifestSchema` erzeugt | Grün |
| **Merge-Gate (M1–M5)** | Welle 1 | Orchestrator | **1** (TS-Signaturfix in `tools/sim-smoke.ts` & `tools/ai-playtest.ts`, danach `verify` + `verify:visual` + `sim:smoke` + `ai:playtest` + `build` 100 % grün) | 0 Merge-Konflikte durch disjunkte File-Ownership; `src/contracts/` unverändert geblieben | Grün (`eefc981`) |
| **M6** End-to-End 3-Tage-Loop | Welle 2 | Single-Agent (Orchestrator) | **1** (`node_modules` nach Windows-Junction-Cleanup per `npm ci` wiederhergestellt; danach 1. kompletter Testlauf grün) | Keine Contract-Änderungen nötig; `DayController` liest `nav-grid.ts` ausschließlich read-only | Grün (`0b90217`) |

---

## Verifikations-Zusammenfassung (Stand nach M6)

- **`npm run typecheck` (`tsc --noEmit`):** 0 Fehler
- **`npm run lint:arch` (`node tools/lint-arch.mjs`):** 36 Quelldateien geprüft, 0 Verstöße gegen die Import-Matrix
- **`npm run test` (`vitest run`):** 8 Testdateien, 49/49 Tests bestanden (`schemas`, `nav-grid`, `world-gen`, `dsl-validator`, `night-sim`, `script-compiler`, `morning-reporter`, `manifest` inkl. binärer `.glb`-Prüfung und `normalize_external.py`)
- **`npm run verify:visual` (`node tools/verify-visual.mjs`):** 0 Console-Errors, 0 Page-Errors, `data-asset-mode="glb"` aktiv
- **`npm run test:e2e` (`playwright test`):** `tests/e2e/full-loop.spec.ts` durchläuft Tag 1 → Abend → Nacht 1 → Morgen 1 → Tag 2 → Abend → Nacht 2 → Morgen 2 → Tag 3 → Abend → Nacht 3 → Morgen 3 im Headless-Chromium mit 0 Console-/Page-Errors
- **`npm run build` (`vite build`):** Production-Bundle erfolgreich erstellt (77 Module)

---

## Erzeugte Playwright-Screenshots zur Sichtprüfung (`artifacts/screenshots/`)

1. `artifacts/screenshots/camp_day.png` (~127 KB in M6 / ~131 KB im Merge-Gate)
   - Geprüft: Helle Tag-Stimmung am Lagerfeuer-Camp, Junge (`boy_base.glb`), Bot (`bot_chassis.glb`), Bunkerhütte, Zonenringe, Bäume/Felsen/Ruinen (`prop_*.glb`), aktive `DayHud` mit HP-/Beacon-/Hardware-Anzeige.
2. `artifacts/screenshots/night_replay.png` (~154 KB in M6 / ~157 KB im Merge-Gate)
   - Geprüft: Dunkler Nacht-/Nebelkontrast, warmes Camp-PointLight vs. harter Bot-SpotLight-Scheinwerferkegel, Loot-Kerne (`loot_core.glb`), `ReplayHud` mit Live-HP, Batterie, Tick, aktiver Regel (`activeRuleId`) und Aktion (`activeAction`).
3. `artifacts/screenshots/bot_closeup.png` (~173 KB in M6 / ~177 KB im Merge-Gate)
   - Geprüft: Nahaufnahme des `bot_chassis.glb` im `GLB`-Modus mit allen 5 montierten Modulen an `SOCKET_HEAD` (`part_sensor_thermal.glb` + `part_sensor_material.glb`), `SOCKET_BACK` (`part_cpu_tactical.glb`), `SOCKET_LEFT_ARM` (`part_module_shield.glb`) und `SOCKET_RIGHT_ARM` (`part_module_heavy_arm.glb`).
4. `artifacts/screenshots/e2e_day3_morning.png` (während `tests/e2e/full-loop.spec.ts` an Tag 3 erzeugt)
   - Geprüft: Vollständiger `MorningReportModal` nach 3 durchlaufenen Spieltagen inkl. KI-Einsatzbericht, `keyMoments`, 1-Klick-Patch-Vorschlägen, `BotMindState`-Traits/`memoryLog` und Tech-Gadget-Werkbank.
