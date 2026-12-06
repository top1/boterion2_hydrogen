# Boy & Bot – Master-Spezifikation (`SPEC.md`)

> **Zweck dieses Dokuments:** Verbindliche „Single Source of Truth“ für Menschen und Coding-Agenten (lokal oder im Swarm).
> Alle Datenstrukturen, Spielregeln, API-Grenzen und 3D-Konventionen in diesem Dokument sind normativ. Abweichungen müssen zuerst hier dokumentiert werden.

---

## 1. Vision & Kernloop

**Kernfantasie:** *Ein verletzlicher Junge zieht einen klapprigen Schrott-Bot groß. Tagsüber erkundet der Junge die Welt, setzt Beacons und birgt Hardware-Teile. Abends baut er die Teile ein und schmiedet gemeinsam mit einer lokalen KI ein Baustein-Skript. Nachts geht der Bot allein auf Farm-Tour. Morgens liefert er Beute, Daten und einen persönlichen Einsatzbericht – und rüstet den Jungen nach und nach mit Tech-Gadgets hoch.*

### Der 4-Phasen-Zyklus (1 Tag)

1. **TAG (Erkundung & Bergung – Junge im Fokus)**
   * Der Junge bewegt sich frei in der 3D-Welt (2D-Logikebene X/Z).
   * Der Bot folgt im Energiespar-/Support-Modus (kleiner Scan-Puls, kein autonomer Kampf).
   * Ziele des Jungen: Versteckte **Bot-Hardware-Teile** in Ruinen bergen, **Beacons** (Nacht-Zielmarker) platzieren, Gefahren ausweichen.
2. **ABEND (Werkbank & Programmierung – Duo + Lokale KI)**
   * Geborgene Hardware wird in die Sockets des Bots eingebaut (sofort sichtbar am 3D-Modell).
   * Der Spieler formuliert in natürlicher Sprache eine Strategie (z. B. *„Sammle Kerne bei Beacon A, meide Patrouillen, brich bei unter 30 % HP ab“*).
   * Die lokale KI kompiliert daraus ein **strikt validiertes Baustein-Skript (DSL)**, das ausschließlich aktuell freigeschaltete Sensoren und Aktionen nutzt.
   * Der Spieler kann das Skript prüfen, manuell nachjustieren oder direkt übernehmen.
3. **NACHT (Autonome Ausführung – Bot im Fokus)**
   * Die Nacht läuft **100 % deterministisch ohne LLM** in der Headless-Engine (`night-sim.ts`).
   * Ergebnis: `NightResult` (Beute, Zustand), `ReplayFrame[]` (für das 15–30 s 3D-Zeitraffer-Replay mit Scheinwerferkegel) und `NightTelemetry` (kompaktes Log für die KI).
4. **MORGEN (Debriefing & Tech-Gadgets – Payoff)**
   * Die lokale KI generiert aus `NightTelemetry` und `BotMindState` einen **subjektiven Einsatzbericht** (passend zum kognitiven `speechTier`) sowie **1–2 konkrete Patch-Vorschläge** fürs nächste Skript.
   * Aus nachts gefarmten Ressourcen baut der Junge **Tech-Gadgets**, die ihm tagsüber neue Zonen öffnen.

---

## 2. Architektur & Strikte Schichtentrennung

### Technologie-Stack
* **Sprache:** TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`)
* **Bundler / Dev:** Vite
* **Schema & Validierung:** Zod (einzige Quelle für TS-Typen + Runtime-Validierung)
* **Tests:** Vitest (Core & AI) + Playwright (visuelle 3D- & E2E-Prüfung)
* **3D-Rendering:** Three.js (Low-Poly, Flat-Shading, niedriges VRAM-Budget)
* **UI:** Schlankes React-Overlay über dem Three.js-Canvas
* **3D-Assets:** Blender (Python-CLI oder Blender-MCP) → `.glb`
* **In-Game-LLM:** OpenAI-kompatibler HTTP-Client (`fetch` auf `/v1/chat/completions`) + deterministischer `MockLLM`

### Verbindliche Import-Matrix

| Verzeichnis | Darf importieren | Darf **NIEMALS** importieren |
|---|---|---|
| `src/contracts/` | `zod` | Alles andere aus `src/`, `three`, `react`, DOM, `fetch` |
| `src/core/` | `src/contracts/` | `three`, `react`, DOM, `window`, `fetch`, `src/ai/`, `src/render/`, `src/ui/` |
| `src/ai/` | `src/contracts/` | `three`, `react`, DOM, `src/render/`, `src/ui/` |
| `src/render/` | `src/contracts/`, reine Read-Only-Snapshots aus `src/core/` | Mutierende Core-Funktionen (außer definierte Input-Events), `src/ai/` |
| `src/ui/` | `src/contracts/`, Fassaden-Hooks für State/Actions | Direkte Three.js-Interna |

---

## 3. Welt-Spezifikation

### Koordinaten & Gitter
* **Spielfeld:** Quadratische 2D-Logikebene `64 x 64` Einheiten (`x` und `z` jeweils in `[-32, +32]`).
* **Lagerfeuer (Camp):** Fest im Zentrum bei `(0, 0)`, sicherer Radius `r = 5.0` (keine Gegner, keine Gefahren).
* **Navigation:** Grobes Nav-Grid (`64 x 64` Zellen, 1 Zelle = 1 Meter). Zellen sind `walkable | blocked | hazard`.
* **Determinismus:** Alle Zufallswerte nutzen ausschließlich `Mulberry32(seed)` aus `src/core/rng.ts`. `Math.random()` ist in `src/core/` strikt verboten.

### Zonenringe (Distanz `d` zum Camp)

| Zone | Distanz `d` | Thema / Optik | Gefahren | Typische Funde |
|---|---|---|---|---|
| **Zone 1: Schrottplatz** | `5 < d <= 14` | Sand/Rost, vereinzelte Felsen & Kisten | Keine bis schwache Patrouillen (Tier 1) | Schrott (`scrap`), erste Basis-Hardware (`sensor_thermal`) |
| **Zone 2: Nebel-Ruinen** | `14 < d <= 24` | Dunkles Moos, Ruinenwände, Sichthindernisse | Patrouillen (Tier 1–2), erste Säure-/Störfelder (`hazard`) | Energiekerne (`core_shard`), `sensor_material`, `cpu_tactical` |
| **Zone 3: Hochrisiko-Sektor** | `24 < d <= 32` | Asche, glühende Risse, dichte Hindernisse | Wächter (`guardian`, Tier 3), dichte Gefahrenfelder | Seltene Kerne (`rare_core`), `module_shield`, `module_heavy_arm` |

### Welt-Entitäten
* **Hindernisse (`obstacle`):** Statisch, blockieren Bewegung und Sichtlinie (Felsen, Ruinen, Bäume).
* **Ressourcen-Knoten (`loot`):** `tier: 1 | 2 | 3`, Ressourcen-Typ (`scrap`, `core_shard`, `rare_core`), Sammelzeit in Ticks.
* **Versteckte Hardware-Teile (`hardware_pickup`):** Liegen an markanten Ruinen-Punkten. Nur der **Junge** kann sie tagsüber bergen (der Bot kann sie nachts mit `sensor_material` lediglich anpingen/melden).
* **Gefahrenfelder (`hazard`):** Kreisförmige Zonen (Radius `2.0..3.5`), verursachen Schaden pro Tick (`damagePerTick`) und verlangsamen um 40 %.
* **Beacons (`beacon`):** Maximal 3 vom Jungen gesetzte Zielmarker (`B1`, `B2`, `B3`) mit Koordinaten `(x, z)`.
* **Gegner (`enemy`):**
  * `patrol`: Bewegt sich auf fester Patrouillen-Route, Sichtradius `6.0`, mittlerer Schaden, niedrige HP.
  * `guardian`: Bewacht Zone-3-Knoten, Sichtradius `8.0`, hoher Schaden, hohe HP, langsamer.

---

## 4. Hardware-Katalog & Capability-API

Die Engine kennt immer den gesamten `WorldState`. Der Bot erhält pro Tick jedoch ausschließlich eine gefilterte `BotPerception`, erzeugt von `capability-api.ts` anhand der aktuell verbauten Hardware.

### Basis-Ausstattung (Stufe 0 – immer aktiv)
* **Chassis:** `chassis_scrap` (HP: `100`, Batterie: `300` Ticks, Tempo: `2.5 m/s`, Cargo: `4` Slots, Max-Regeln: `4`, max. 1 Bedingung pro Regel).
* **Basis-Sensoren:**
  * `self.hpPct` (`0..100`)
  * `self.batteryPct` (`0..100`)
  * `self.cargoFree` (`0..cargoMax`)
  * `self.distToCamp` (`number`, Meter)
  * `nearestObjectDist` (`number`, Meter – **ohne** Typ-Unterscheidung!)
* **Basis-Aktionen:**
  * `retreatToCamp` (kehrt auf kürzestem Weg zum Camp zurück und beendet die Nacht sicher)
  * `moveToBeacon` (Param: `beaconId: "B1" | "B2" | "B3" | "nearest"`)
  * `collectNearest` (sammelt nächstgelegenes Loot-Objekt im Radius `6.0`)
  * `wander` (zufällige lokale Bewegung, deterministisch per Seed)

### Freischaltbare Hardware-Module

| ID | Name | Socket | Schaltet Sensoren frei | Schaltet Aktionen / Boni frei |
|---|---|---|---|---|
| `sensor_thermal` | Wärmesensor | `SOCKET_HEAD` | `nearestEnemyDist`, `enemiesInRadius`, `enemyThreatLevel` (`0..3`) | `evadeEnemy` (Param: `minSafeDist: number`), `kiteAndPulse` |
| `sensor_material` | Material-Scanner | `SOCKET_HEAD` *(oder austauschbar / Dual-Head)* | `nearestLootTier` (`1..3`), `nearestLootDist`, `hazardAhead` (`0 \| 1`) | `collectHighTier` (Param: `minTier: 1 \| 2 \| 3`), `avoidHazard` |
| `cpu_tactical` | Taktik-Co-Prozessor | `SOCKET_BACK` | `ticksRemaining` | Erhöht Max-Regeln von `4` auf `8`, erlaubt `AND`-Verknüpfung (bis zu 3 Bedingungen pro Regel), erhöht `speechTier` auf `2` (später `3`) |
| `module_shield` | Schild-Emitter | `SOCKET_LEFT_ARM` | `shieldReady` (`0 \| 1`) | `activateShield` (absorbiert 50 Schaden für 20 Ticks, Cooldown 60 Ticks), `+30` Max-HP |
| `module_heavy_arm` | Schwerlast-Arm | `SOCKET_RIGHT_ARM` | – | `+4` Cargo-Slots, Sammelzeit halbiert, ermöglicht `stunStrike` (betäubt nahen Gegner für 15 Ticks, Cooldown 50 Ticks) |

*(Hinweis für M0–M6: `SOCKET_HEAD` unterstützt im Prototyp bis zu 2 Sensor-Slots oder ein kombiniertes Head-Rack, sodass `sensor_thermal` und `sensor_material` gleichzeitig verbaut werden können.)*

---

## 5. Baustein-DSL-Spezifikation

Das lokale LLM generiert **niemals** ausführbaren Code, sondern ausschließlich JSON gegen `BotScriptSchema` (Zod).

### Struktur eines `BotScript`
```json
{
  "scriptName": "string (max 40 Zeichen)",
  "rules": [
    {
      "id": "r1",
      "priority": 100,
      "when": {
        "all": [
          { "sensor": "self.hpPct", "op": "<=", "value": 30 }
        ]
      },
      "do": {
        "action": "retreatToCamp",
        "params": {}
      },
      "reason": "Kurze Begründung für HUD & Telemetrie"
    }
  ]
}
```

### Erlaubte Operatoren (`op`)
* `"<"`, `"<="`, `"=="`, `">="`, `">"`
* Alle Sensorwerte sind numerisch (`boolean` wird als `0 | 1` abgebildet), damit kleine LLMs keine Typ-Verwechslungen erzeugen.

### Ausführungssemantik (`dsl-interpreter.ts`)
1. Regeln werden absteigend nach `priority` sortiert (höchste Zahl zuerst).
2. Pro Tick wird die **erste Regel** ausgeführt, deren `when.all`-Bedingungen alle `true` sind.
3. Trifft keine Regel zu, führt der Bot als Fallback `wander` aus (und loggt `fallbackTick`).
4. **Harte Validierung (`dsl-validator.ts`):**
   * Prüft gegen Zod-Schema.
   * Prüft `rules.length <= manifest.maxRules`.
   * Prüft `rule.when.all.length <= manifest.maxConditionsPerRule`.
   * Prüft, ob jeder verwendete `sensor` in `manifest.unlockedSensors` enthalten ist.
   * Prüft, ob jede verwendete `action` in `manifest.unlockedActions` enthalten ist.
   * Gibt bei Fehlern ein Array präziser Fehlermeldungen zurück (z. B. `Rule r2 uses locked sensor 'nearestEnemyDist' (requires sensor_thermal)`).

---

## 6. Nacht-Simulation, Telemetrie & Replay-Vertrag

### Simulationsparameter (`night-sim.ts`)
* **Tick-Rate:** `5 Hz` (`dt = 0.2 s` Simulationszeit pro Tick).
* **Nachtdauer:** Maximal `300 Ticks` (= 60 Sekunden Simulationszeit, im 3D-Replay bei 2x–4x Tempo in 15–30 Sekunden abspielbar).
* **Batterieverbrauch:** `1` pro Tick Bewegung/Aktion. Bei `battery == 0` wird automatisch ein Not-Rückzug ausgelöst (halbes Tempo, kein Sammeln).
* **Tod / Wrack (`wrecked`):** Sinkt `hp <= 0`, endet die Nacht sofort. Der Bot verliert **50 %** der geladenen Beute (abgerundet), wird als Wrack ans Camp geschleppt und startet den nächsten Tag mit `30 % HP`.

### `ReplayFrame` (für `render/replay-player.ts`)
Gespeichert für jeden Tick (oder alle 2 Ticks):
* `tick: number`
* `botPos: { x: number; z: number }`
* `botRotY: number` (Blickrichtung in Radiant)
* `botHpPct: number`
* `botBatteryPct: number`
* `activeRuleId: string | null`
* `activeAction: string`
* `enemies: Array<{ id: string; x: number; z: number; alert: boolean }>`
* `events: Array<{ type: "hit" | "loot" | "shield" | "stun" | "hazard" | "retreat" | "wrecked"; x: number; z: number; value?: number }>`

### `NightTelemetry` (Input für das lokale LLM – kompakt < 800 Tokens)
* `day: number`
* `outcome: "returned" | "emergency_retreat" | "wrecked"`
* `ticksSurvived: number`
* `endHpPct: number`
* `endBatteryPct: number`
* `lootCollected: { scrap: number; core_shard: number; rare_core: number }`
* `lootLost: number`
* `ruleStats: Array<{ ruleId: string; triggerCount: number }>`
* `keyMoments: Array<{ tick: number; type: string; zone: 1 | 2 | 3; detail: string; missingCapabilityHint?: string }>` *(max. 6 Einträge, priorisiert nach Schaden/Beute/Fehlschlag)*

---

## 7. Lokale KI-Schicht (`src/ai/`)

### Schnittstelle (`llm-client.ts`)
* OpenAI-kompatibler Endpoint via `.env`:
  * `VITE_LLM_BASE_URL` (Default: `http://localhost:8080/v1`)
  * `VITE_LLM_MODEL` (Default: `local-model`)
  * `VITE_LLM_MODE` (`"mock" | "live"`, Default im Test: `"mock"`)
* Unterstützt JSON-Mode (`response_format: { type: "json_object" }`), mit robustem JSON-Extractor (strippt Markdown-Codefences, falls ein kleines Modell sie trotzdem ausgibt).

### Script-Compiler & Self-Healing Repair Loop (`script-compiler.ts`)
1. Baut kompakten Prompt aus: `CapabilityManifest` + aktuellem Skript + optionaler letzter Telemetrie + Spieler-Anweisung.
2. Parst Antwort und führt `dsl-validator.ts` aus.
3. **Repair Loop:** Bei Validierungsfehler werden exakt die Fehlermeldungen an das LLM zurückgespielt (**maximal 3 Versuche**).
4. Scheitern alle 3 Versuche, bleibt das letzte gültige Skript aktiv und die UI meldet den Fehler transparent.

### Morgen-Chronist & `BotMindState` (`morning-reporter.ts`)
* **`BotMindState`:**
  * `speechTier: 1 | 2 | 3`
    * Tier 1 (Start): Kurz, abgehackt, technisch (*„KONTAKT SEKTOR 2. SCHADEN 35 %. RÜCKZUG.“*).
    * Tier 2 (mit `cpu_tactical`): Sachlich, erste eigene Beobachtungen und Rückfragen.
    * Tier 3 (ab Tag 4 + Upgrades): Partnerschaftlich, reflektiert, verbindet eigene Scans mit Zielen des Jungen.
  * `traits`: `{ caution: number; trustInBoy: number; curiosity: number }` (jeweils `0..100`).
    * Mechanische Updates: `wrecked` → `caution +12, trustInBoy -8`; `returned` mit viel Loot → `trustInBoy +6, curiosity +5`.
  * `memoryLog: string[]` (Rolling Window, max. 5 Ein-Satz-Einträge).
* **Output (`MorningReportSchema`):**
  * `reportText: string` (max. 120 Wörter, im Stil des `speechTier`)
  * `patchSuggestions: Array<{ title: string; reason: string; suggestedInstruction: string }>` (1–2 Vorschläge; 1-Klick-Übernahme in den Compiler)
  * `memoryEntry: string` (1 Satz für `memoryLog`)

---

## 8. Tech-Gadgets für den Jungen (Progression & Payoff)

Aus den nachts gefarmten Ressourcen baut der Junge am Lagerfeuer Gadgets, die seine Tag-Phase spürbar verändern:

| Gadget-ID | Name | Kosten | Effekt am Tag |
|---|---|---|---|
| `gadget_visor` | Scanner-Brille | `10 scrap`, `2 core_shard` | Zeigt Sichtkegel von Patrouillen/Wächtern und markiert `hardware_pickup`-Signale durch Nebel hindurch. |
| `gadget_boots` | Schub-Stiefel | `15 scrap`, `4 core_shard` | Aktiviert einen Dash (Spacebar, 3 s Cooldown), der kurzzeitig über `hazard`-Felder hinwegspringt. |
| `gadget_decoy` | EMP-Lockvogel | `20 scrap`, `3 rare_core` | Wirft einen Lockvogel (E-Taste, 12 s Cooldown), der Wächter in Zone 3 weglockt und den Zugang zu High-End-Bot-Teilen öffnet. |

---

## 9. 3D- & Blender-Asset-Vertrag

Alle `.glb`-Dateien in `public/assets/models/` (egal ob per Blender-Python-CLI, Blender-MCP oder späterer Image-to-3D-Normalisierung erzeugt) **müssen** folgende Regeln erfüllen:

1. **Maßstab:** `1 Blender Unit = 1 Meter = 1 Three.js Unit`.
2. **Pivot (Ursprung):** Unten mittig auf `(0, 0, 0)`. Kein Mesh darf unter `y = 0` ragen (Ausnahme: explizit schwebende Effekte).
3. **Ausrichtung:** Vorderseite zeigt im exportierten glTF auf **`+Z`** (`rotation.y = 0` blickt nach `+Z`).
4. **Stil:** Strikter Low-Poly-Look mit **Flat-Shading** (keine Smooth-Normals), keine großen Texturen. Farben über einheitliche Materialien oder Vertex-Colors aus der Projekt-Palette:
   * Camp/Warm: `#ff9f43`, `#ee5253`
   * Bot-Metall: `#576574`, `#8395a7`, `#c8d6e5`
   * Tech/Emissive: `#00d2d3` (Scan/Kerne), `#1dd1a1` (Schild), `#ff6b6b` (Gefahr/Gegner)
   * Welt/Terrain: `#222f3e`, `#2e4053`, `#4b6584`, `#778ca3`
5. **Poly-Budgets (Dreiecke):**
   * `bot_chassis.glb`: max. `1.200` Tris
   * Bot-Module (`part_*.glb`): max. `600` Tris
   * Charaktere & Gegner: max. `1.000` Tris
   * Umwelt-Props: max. `400` Tris
6. **Pflicht-Sockets am `bot_chassis.glb`:**
   Exakte `Empty`-Nodes als Kinder des Root-Objekts:
   * `SOCKET_HEAD`
   * `SOCKET_LEFT_ARM`
   * `SOCKET_RIGHT_ARM`
   * `SOCKET_BACK`
7. **Manifest (`public/assets/models/assets.manifest.json`):**
   Wird beim Export automatisch erzeugt und listet für jedes Asset `{ id, path, triangles, sockets }`. Fehlt ein `.glb`, fällt `render/` automatisch auf einen farbcodierten Greybox-Platzhalter zurück.

---

## 10. Verifikations- & Test-Standards

Jeder Meilenstein muss über ein zentrales Prüfkommando verifizierbar sein:

```bash
npm run verify
```

`npm run verify` führt in dieser Reihenfolge aus:
1. `npm run typecheck` (`tsc --noEmit` – 0 Fehler)
2. `npm run lint:arch` (prüft die Import-Matrix aus Abschnitt 2 – 0 Verstöße)
3. `npm run test` (Vitest: Contracts, Core-Simulation, Determinismus, AI-Mock & Repair-Loop)
4. *(ab M4)* `npm run verify:visual` (Playwright startet App im Headless-Browser, prüft 0 Console-/WebGL-Errors, speichert deterministische Screenshots in `artifacts/screenshots/`)