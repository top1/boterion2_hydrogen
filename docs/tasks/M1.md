# Task M1: Deterministische 2D-Welt & Navigation (Headless)

- **Abhängigkeiten:** `M0`
- **Parallelisierbar:** Ja (mit `M3`, `M4`, `M5`)

---

## Ziel

Erstellung der rein datengetriebenen, 100 % deterministischen Spielwelt in `src/core/` inklusive Seeded PRNG, Zonenring-Generator und Grid-Pathfinding – komplett ohne Rendering oder DOM.

---

## Zu erstellende Dateien

- `src/core/rng.ts`
- `src/core/world-gen.ts`
- `src/core/nav-grid.ts`
- `tests/core/world-gen.test.ts`
- `tests/core/nav-grid.test.ts`

---

## Anforderungen

1. **`src/core/rng.ts`:**
   - Implementiere `createRng(seed: number)` auf Basis von Mulberry32.
   - Methoden: `next()` (`[0, 1)`), `range(min, max)`, `int(min, max)`, `pick<T>(arr: readonly T[])`.
2. **`src/core/world-gen.ts`:**
   - `generateWorld(seed: number): WorldState`
   - Spielfeld `64 x 64` (`x, z in [-32, +32]`), Camp-Zentrum `(0, 0)` mit garantiert freiem Radius `r = 5.0`.
   - Erzeugt die 3 Zonenringe aus `docs/SPEC.md` §3:
     - Zone 1 (`5 < d <= 14`): Hindernisse, Tier-1-Loot (`scrap`), 1 `hardware_pickup` (`sensor_thermal`).
     - Zone 2 (`14 < d <= 24`): Ruinen-Hindernisse, `patrol`-Gegner mit Patrouillen-Wegpunkten, `hazard`-Felder, Tier-2-Loot (`core_shard`), 2 `hardware_pickup`s (`sensor_material`, `cpu_tactical`).
     - Zone 3 (`24 < d <= 32`): Dichte Hindernisse, `guardian`-Gegner, `hazard`-Felder, Tier-3-Loot (`rare_core`), 2 `hardware_pickup`s (`module_shield`, `module_heavy_arm`).
   - Alle erzeugten `hardware_pickup`- und `loot`-Positionen müssen begehbar und vom Camp `(0, 0)` aus erreichbar sein.
3. **`src/core/nav-grid.ts`:**
   - Konvertiert Weltkoordinaten `[-32, 32]` ↔ Grid-Indizes `[0, 63]`.
   - Implementiert deterministisches A*-Pathfinding: `findPath(grid, start, goal, options?: { avoidHazards?: boolean }): Vec2[]`.
   - Unterstützt optionale hohe Bewegungskosten für `hazard`-Zellen, wenn `avoidHazards: true`.

---

## Abnahmekriterien (Gate)

- [ ] `npm run verify` läuft grün durch (0 Architektur-Verstöße, 0 Typfehler).
- [ ] **Determinismus-Test:** `generateWorld(42)` zweimal aufgerufen liefert bit-identisches `JSON.stringify`.
- [ ] **Erreichbarkeits-Test:** Für mindestens 5 verschiedene Seeds sind alle 5 `hardware_pickup`s per `findPath` vom Camp `(0, 0)` aus erreichbar.
- [ ] **Hazard-Umgehung:** `findPath` mit `avoidHazards: true` umgeht ein Gefahrenfeld, wenn ein freier Umweg existiert.