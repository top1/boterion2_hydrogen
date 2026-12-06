# Agent-Regeln (`AGENT_RULES.md`)

> **Verbindliche Arbeitsanweisung für alle Coding-Agenten** (sequenziell lokal oder parallel im Swarm).
> Lies vor Beginn jeder Aufgabe zuerst `docs/SPEC.md` und danach ausschließlich dein aktuelles Ticket unter `docs/tasks/M*.md`.

---

## 1. Goldene Regeln

1. **SPEC ist Gesetz:** Alle Datenstrukturen, Sensoren, Aktionen, Socket-Namen und Import-Grenzen folgen exakt `docs/SPEC.md`. Erfinde keine eigenen Felder oder Abkürzungen.
2. **Kein Scope-Creep:** Bearbeite **nur** die in deinem aktuellen Task-Ticket aufgeführten Dateien und Verzeichnisse.
3. **Keine stillen Typ-Tricks:** `any`, `@ts-ignore`, `@ts-expect-error` und `as unknown as ...` sind verboten.
4. **Determinismus im Core:** In `src/core/` ist `Math.random()` sowie `Date.now()` strikt verboten. Nutze ausschließlich `src/core/rng.ts`.
5. **Keine Code-Ausführung aus LLM-Outputs:** Niemals `eval()`, `new Function()` oder dynamisches Skript-Ausführen für Bot-Logik verwenden.
6. **Strikte Import-Matrix einhalten:**
   - `src/contracts/` → nur `zod`
   - `src/core/` → nur `src/contracts/`
   - `src/ai/` → nur `src/contracts/`
   - `src/render/` → `src/contracts/` + Read-Only-Snapshots aus `src/core/`
   - `src/ui/` → `src/contracts/` + Fassaden-Hooks/State-Container

---

## 2. Pflicht-Workflow pro Aufgabe

Arbeite jedes Ticket in exakt dieser Schleife ab:

1. **Verstehen:** Lies `docs/SPEC.md` (relevante Abschnitte) und `docs/tasks/M<N>.md`.
2. **Implementieren:** Schreibe sauberen, modularen TypeScript-/Python-Code. Halte Funktionen klein und testbar.
3. **Testen:** Schreibe die im Ticket geforderten Tests unter `tests/`.
4. **Verifizieren:** Führe im Projekt-Root aus:
   ```bash
   npm run verify
   ```
5. **Fix-Loop:** Falls `npm run verify` fehlschlägt, lies die vollständige Fehlermeldung, behebe die Ursache (nicht den Test abschalten!) und führe `npm run verify` erneut aus, bis alle Checks grün sind.
6. **Abschluss:** Ein Ticket gilt erst als **FERTIG**, wenn `npm run verify` mit Exit-Code `0` durchläuft und alle Abnahmekriterien (Gates) des Tickets erfüllt sind.

---

## 3. Regeln für parallele Swarm-Agenten

- **M0 ist immer seriell** und friert `src/contracts/` ein.
- **Nach M0** dürfen folgende Stränge parallel laufen:
  - Strang A: `M1` → `M2` (`src/core/`, `tests/core/`)
  - Strang B: `M3` (`src/ai/`, `tests/ai/`)
  - Strang C: `M4` (`src/render/`, `src/ui/`, `tools/verify-visual.mjs`)
  - Strang D: `M5` (`tools/blender/`, `public/assets/models/`)
- **M6** integriert alle Stränge nach deren Abschluss.
- **Keine Datei-Kollisionen:** Kein Agent darf während M1–M5 `src/contracts/` ändern, ohne dass der Koordinator einen expliziten Contract-Patch freigibt.

---

## 4. Benchmark-Protokollierung (für Vergleiche)

Notiere am Ende jedes abgeschlossenen Meilensteins (z. B. in `artifacts/benchmark_log.md` oder im Commit-Text):
- Meilenstein-ID (`M0`..`M6`)
- Anzahl der `npm run verify`-Durchläufe bis grün
- Ob menschliches Eingreifen nötig war (`ja/nein`)