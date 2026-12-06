# Task M4: 3D-Viewer-Skelett (Three.js Greybox + Nacht-Replay)

- **Abhängigkeiten:** `M0` (für vollständiges Demo-Replay idealerweise nach `M2`, kann aber mit Mock-`ReplayFrame[]` parallel gestartet werden)
- **Parallelisierbar:** Ja (mit `M1`, `M2`, `M3`, `M5`)

---

## Ziel

Ein stimmungsvoller Low-Poly-3D-Viewer in Three.js, der die Welt und das Nacht-Replay abspielt – zunächst mit farbcodierten Platzhalter-Meshes, aber bereits mit vollständiger Socket-Logik (`SOCKET_*`), Scheinwerfer-Beleuchtung, React-HUD und automatisierter Playwright-Screenshot-Prüfung.

---

## Zu erstellende Dateien

- `src/render/scene-setup.ts`
- `src/render/world-mesh.ts`
- `src/render/bot-rig.ts`
- `src/render/replay-player.ts`
- `src/ui/App.tsx`
- `src/ui/ReplayHud.tsx`
- `src/ui/WorkbenchModal.tsx`
- `src/ui/MorningReportModal.tsx`
- `src/main.tsx`
- `tools/verify-visual.mjs`

---

## Anforderungen

1. **`src/render/scene-setup.ts`:**
   - Schräge Top-Down-Perspektivkamera (Smooth-Follow auf Bot oder Junge, Mausrad-Zoom).
   - Zwei Lichtstimmungen umschaltbar: `day` (warmes DirectionalLight + dezenter Nebel) und `night` (dunkler Himmel, warmes flackerndes Lagerfeuer-PointLight bei `(0,0)`, dramatischer SpotLight-Scheinwerfer am Bot).
2. **`src/render/world-mesh.ts`:**
   - Rendert `WorldState`: Low-Poly-Boden (Flat-Shading, Zonenring-Farben aus `docs/SPEC.md` §9), Hindernisse, leuchtende Emissive-Kerne (`loot`), Gefahrenfelder (pulsierende rote Ringe), Beacons (Licht-Säulen) und Gegner.
3. **`src/render/bot-rig.ts`:**
   - Baut einen modularen Bot-Container mit den 4 Pflicht-Sockets (`SOCKET_HEAD`, `SOCKET_LEFT_ARM`, `SOCKET_RIGHT_ARM`, `SOCKET_BACK`).
   - Lädt `.glb`-Dateien aus `public/assets/models/assets.manifest.json`, falls vorhanden – fällt sonst nahtlos auf saubere, farbcodierte Low-Poly-Geometrien zurück.
   - Funktion `syncHardware(installed: HardwareId[])` dockt Module dynamisch an den jeweiligen Socket an.
4. **`src/render/replay-player.ts` & `src/ui/ReplayHud.tsx`:**
   - Spielt `ReplayFrame[]` flüssig interpoliert ab (`1x`, `2x`, `4x`, `Pause`, `Skip`).
   - Zeigt live im HUD an: HP, Batterie, aktueller Tick und **welche Regel (`activeRuleId` + `activeAction`) gerade feuert**.
   - Unterstützt URL-Parameter `?autorun=night_demo&seed=42` für automatisierte visuelle Tests.
5. **`tools/verify-visual.mjs`:**
   - Startet Vite-Dev-Server, öffnet App in Playwright (Headless Chromium), prüft **0 Console-Errors** und **0 Page-Errors**, und speichert Screenshots in `artifacts/screenshots/`:
     - `camp_day.png`
     - `night_replay.png`
     - `bot_closeup.png`
   - In `package.json` als `"verify:visual": "node tools/verify-visual.mjs"` eintragen und in `npm run verify` anhängen.

---

## Abnahmekriterien (Gate)

- [ ] `npm run verify` (inkl. `verify:visual`) läuft fehlerfrei durch.
- [ ] Alle 3 Screenshots existieren in `artifacts/screenshots/` und sind nicht leer (> 10 KB).
- [ ] 0 WebGL-, Console- oder uncaught Page-Errors im Browser.
- [ ] `src/render/` mutiert nirgends den Core-State direkt.