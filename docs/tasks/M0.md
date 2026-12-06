# Task M0: Projekt-Fundament, Contracts & Agent-Harness

- **Abhängigkeiten:** Keine (muss als Erstes abgeschlossen werden)
- **Parallelisierbar:** Nein (friert `src/contracts/` für alle folgenden Tasks ein)

---

## Ziel

Ein sauberes, lauffähiges TypeScript/Vite-Projektgerüst mit allen verbindlichen Zod-Schemas aus `docs/SPEC.md`, einer automatisierten Architektur-Prüfung (`lint:arch`) und einem funktionierenden `npm run verify`-Kommando.

---

## Zu erstellende Dateien

- `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`
- `src/contracts/world.schema.ts`
- `src/contracts/hardware.schema.ts`
- `src/contracts/dsl.schema.ts`
- `src/contracts/telemetry.schema.ts`
- `src/contracts/bot-mind.schema.ts`
- `src/contracts/index.ts` (Re-Exports aller Schemas und abgeleiteten TS-Typen)
- `tools/lint-arch.mjs` (prüft die Import-Matrix aus `docs/SPEC.md` §2 auf allen `.ts`/`.tsx`-Dateien in `src/`)
- `tests/contracts/schemas.test.ts`

---

## Anforderungen

1. **TypeScript-Konfiguration:** `"strict": true`, `"noUncheckedIndexedAccess": true`, `"noEmit": true`.
2. **Dependencies:** `zod`, `three`, `@types/three`, `react`, `react-dom`, `@types/react`, `@types/react-dom`, `vite`, `@vitejs/plugin-react`, `vitest`, `typescript`.
3. **Contracts (`src/contracts/`):**
   - `world.schema.ts`: `Vec2`, `ZoneId (1|2|3)`, `NavCell`, `Obstacle`, `LootNode`, `HardwarePickup`, `HazardZone`, `Beacon`, `Enemy`, `WorldState`.
   - `hardware.schema.ts`: `HardwareId`, `SocketName`, `HardwareSpec`, `CapabilityManifest`, `GadgetId`, `GadgetSpec`, sowie die vollständigen konstanten Kataloge (`HARDWARE_CATALOG`, `GADGET_CATALOG`) exakt gemäß `docs/SPEC.md` §4 & §8.
   - `dsl.schema.ts`: `SensorId`, `ActionId`, `Operator`, `Condition`, `Rule`, `BotScript` exakt gemäß `docs/SPEC.md` §5.
   - `telemetry.schema.ts`: `ReplayEvent`, `ReplayFrame`, `NightOutcome`, `KeyMoment`, `NightTelemetry`, `NightResult` exakt gemäß `docs/SPEC.md` §6.
   - `bot-mind.schema.ts`: `BotTraits`, `SpeechTier`, `BotMindState`, `PatchSuggestion`, `MorningReport` exakt gemäß `docs/SPEC.md` §7.
4. **Scripts in `package.json`:**
   - `"typecheck": "tsc --noEmit"`
   - `"lint:arch": "node tools/lint-arch.mjs"`
   - `"test": "vitest run"`
   - `"verify": "npm run typecheck && npm run lint:arch && npm run test"`

---

## Abnahmekriterien (Gate)

- [ ] `npm run verify` läuft in unter 10 Sekunden mit Exit-Code `0` durch.
- [ ] `tests/contracts/schemas.test.ts` testet gültige und ungültige Beispiele für alle 5 Schema-Dateien.
- [ ] `tools/lint-arch.mjs` erkennt nachweislich einen verbotenen Import (z. B. `three` in `src/core/`) und bricht mit Exit-Code `1` ab.