# Task M3: Lokale KI-Schicht (Script-Compiler & Morgen-Chronist)

- **Abhängigkeiten:** `M0` (und nutzt `validateBotScript` aus `M2` oder injizierbare Validator-Funktion)
- **Parallelisierbar:** Ja (mit `M1`, `M2`, `M4`, `M5` – Validator per Dependency Injection entgegennehmen!)

---

## Ziel

Implementierung der kompletten lokalen LLM-Anbindung in `src/ai/` inklusive OpenAI-kompatiblem Client, deterministischem `MockLLM`, Self-Healing Repair-Loop für Baustein-Skripte und dem charaktergetriebenen Morgen-Chronisten.

---

## Zu erstellende Dateien

- `src/ai/llm-client.ts`
- `src/ai/json-extract.ts`
- `src/ai/script-compiler.ts`
- `src/ai/morning-reporter.ts`
- `tools/ai-playtest.ts` (interaktiver CLI-Test gegen Mock oder Live-LLM via `npm run ai:playtest`)
- `tests/ai/script-compiler.test.ts`
- `tests/ai/morning-reporter.test.ts`

---

## Anforderungen

1. **`src/ai/llm-client.ts`:**
   - Interface `LlmClient { completeJson(systemPrompt: string, userPrompt: string): Promise<string> }`.
   - `OpenAiCompatibleClient`: nutzt `fetch` gegen `${baseUrl}/chat/completions`, unterstützt `response_format: { type: "json_object" }`, konfigurierbares Timeout (Default `30_000 ms`) und sauberes Fehlerhandling.
   - `MockLlmClient`: deterministische Implementierung für Offline-Tests und Demo-Modus (kann auch gezielt fehlerhafte erste Antworten liefern, um den Repair-Loop zu testen).
2. **`src/ai/json-extract.ts`:**
   - Extrahiert robust das erste gültige JSON-Objekt aus einer LLM-Antwort (strippt ` ```json ... ``` ` Codefences und eventuellen Fließtext davor/danach).
3. **`src/ai/script-compiler.ts`:**
   - `compileBotScript(params: { client: LlmClient; instruction: string; manifest: CapabilityManifest; currentScript: BotScript; lastTelemetry?: NightTelemetry; validate: (raw: unknown, m: CapabilityManifest) => ValidationResult }): Promise<CompileResult>`
   - **Self-Healing Repair Loop:** Schlägt JSON-Parsing oder `validate()` fehl, sendet der Compiler die exakten Fehlermeldungen als Korrektur-Prompt zurück ans LLM (**maximal 3 Versuche**).
   - Scheitern alle 3 Versuche, gibt er `{ ok: false, fallbackScript: currentScript, attempts, errors }` zurück.
4. **`src/ai/morning-reporter.ts`:**
   - `generateMorningReport(params: { client: LlmClient; telemetry: NightTelemetry; mind: BotMindState }): Promise<MorningReport>`
   - Prompt berücksichtigt strikt `mind.speechTier` (`1`: abgehackt/mechanisch, `2`: sachlich/neugierig, `3`: partnerschaftlich), `mind.traits` und `mind.memoryLog`.
   - Validiert Output gegen `MorningReportSchema` (mit 1 Retry + deterministischem Template-Fallback, falls das lokale Modell ungültiges JSON liefert).

---

## Abnahmekriterien (Gate)

- [ ] `npm run verify` läuft grün durch.
- [ ] **Repair-Loop-Test:** Mock-LLM gibt im 1. Versuch einen gesperrten Sensor zurück, im 2. Versuch ein gültiges Skript → `compileBotScript` liefert `ok: true` mit `attempts: 2`.
- [ ] **Fallback-Test:** Mock-LLM gibt 3× Schrott zurück → `compileBotScript` crasht nicht, sondern liefert sauber `fallbackScript`.
- [ ] **Chronist-Test:** `generateMorningReport` liefert für `speechTier` 1, 2 und 3 jeweils schema-konforme `MorningReport`-Objekte inkl. `patchSuggestions` und `memoryEntry`.