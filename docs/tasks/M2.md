# Task M2: Bot-API, DSL-Interpreter & Nacht-Simulator (Headless)

- **Abhängigkeiten:** `M1`
- **Parallelisierbar:** Ja (mit `M3`, `M4`, `M5`)

---

## Ziel

Der komplette taktische Kern der Nachtschicht läuft deterministisch im Headless-Core: Hardware schaltet Sensoren/Aktionen frei, der Validator blockiert gesperrte Fähigkeiten, der Interpreter steuert den Bot und der Simulator liefert `NightResult`, `ReplayFrame[]` und `NightTelemetry`.

---

## Zu erstellende Dateien

- `src/core/capability-api.ts`
- `src/core/dsl-validator.ts`
- `src/core/dsl-interpreter.ts`
- `src/core/night-sim.ts`
- `src/core/progression.ts`
- `tools/sim-smoke.ts` (CLI-Smoke-Test, ausführbar via `npm run sim:smoke`)
- `tests/core/dsl-validator.test.ts`
- `tests/core/night-sim.test.ts`

---

## Anforderungen

1. **`src/core/capability-api.ts`:**
   - `buildCapabilityManifest(installed: HardwareId[]): CapabilityManifest`
   - `computeBotPerception(state, installed): Record<SensorId, number>` (liefert nur freigeschaltete Sensoren; gesperrte Sensoren sind nicht enthalten).
   - Berechnet abgeleitete Bot-Stats (Max-HP, Cargo-Kapazität, Sammelzeit-Faktor, Max-Regeln, Max-Bedingungen) aus `HARDWARE_CATALOG`.
2. **`src/core/dsl-validator.ts`:**
   - `validateBotScript(raw: unknown, manifest: CapabilityManifest): { ok: true; script: BotScript } | { ok: false; errors: string[] }`
   - Prüft Zod-Schema, Regel-Limit, Bedingungs-Limit sowie jeden verwendeten Sensor und jede Aktion gegen `manifest`.
   - Fehlermeldungen müssen konkret nennen, welche Regel und welcher gesperrte Sensor/Aktion betroffen ist.
3. **`src/core/dsl-interpreter.ts`:**
   - `selectActiveRule(script: BotScript, perception: Record<string, number>): Rule | null`
   - Sortiert Regeln deterministisch absteigend nach `priority` (bei Gleichstand nach `id`), wertet `when.all` aus, gibt erste passende Regel zurück.
4. **`src/core/night-sim.ts`:**
   - `simulateNight(params: { world: WorldState; day: number; seed: number; installedHardware: HardwareId[]; script: BotScript }): NightResult`
   - Simuliert max. `300 Ticks` (`5 Hz`), inkl. Bewegung (über `nav-grid.ts`), Patrouillen-Gegnern, Gefahrenfeldern, Schild/Stun-Cooldowns, Batterie-Notrückzug und Wrack-Logik (`50 %` Beuteverlust bei `hp <= 0`).
   - Erzeugt vollständige `ReplayFrame[]` und kompakte `NightTelemetry` (max. `6` priorisierte `keyMoments`, inkl. `missingCapabilityHint`, z. B. `"sensor_thermal"` bei blindem Hinterhalt).
5. **`src/core/progression.ts`:**
   - Reine State-Transitions für: Hardware einbauen, Beacons setzen (max. 3), Boy-Gadgets craften (`gadget_visor`, `gadget_boots`, `gadget_decoy`), Tag hochzählen, `BotMindState`-Traits nach Nachtergebnis aktualisieren.

---

## Abnahmekriterien (Gate)

- [ ] `npm run verify` läuft grün durch.
- [ ] `npm run sim:smoke` läuft durch und gibt eine lesbare Telemetrie-Zusammenfassung für einen Stufe-0-Bot vs. upgegradeten Bot aus.
- [ ] **Capability-Test:** Ein Skript mit `nearestEnemyDist` wird ohne `sensor_thermal` abgelehnt und mit `sensor_thermal` akzeptiert.
- [ ] **Balance-Test:** Über 10 Seeds überlebt ein Bot mit `sensor_thermal` + Ausweich-Regel in Zone 2 signifikant häufiger (oder bringt mehr Loot heim) als ein blinder Stufe-0-Bot.
- [ ] **Determinismus-Test:** Zwei Aufrufe von `simulateNight` mit identischen Parametern liefern identische `NightResult`-Objekte.