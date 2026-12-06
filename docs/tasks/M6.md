# Task M6: Tag-Phase des Jungen & Kompletter „Boy & Bot“-Kreislauf

- **Abhängigkeiten:** `M2`, `M3`, `M4`, `M5`
- **Parallelisierbar:** Nein (Integrations-Meilenstein)

---

## Ziel

Verbindung aller Schichten zu einem durchgängig spielbaren 3–5-Tage-Prototyp: Der Junge erkundet tagsüber als verletzlicher Scavenger, birgt Bot-Hardware, setzt Beacons, programmiert abends mit der lokalen KI seinen Bot, schaut nachts das 3D-Replay und rüstet sich morgens mit Tech-Gadgets für tiefere Zonen hoch.

---

## Zu erstellende / zu erweiternde Dateien

- `src/render/day-controller.ts` (WASD-Steuerung des Jungen, Kollision gegen `nav-grid.ts`, Beacon-Platzierung, Hardware-Bergung, Gadget-Aktionen)
- `src/ui/DayHud.tsx` (Ressourcen, Beacons, Gadget-Cooldowns, „Zum Lagerfeuer / Abend starten“)
- `src/ui/WorkbenchModal.tsx` (Hardware einbauen mit Live-3D-Vorschau am Bot, Prompt an lokale KI, generiertes Skript ansehen & manuell nachjustieren)
- `src/ui/MorningReportModal.tsx` (KI-Bericht im `speechTier`-Stil, 1-Klick-Übernahme von Patch-Vorschlägen, Tech-Gadget-Crafting)
- `src/ui/App.tsx` (vollständige Phasen-State-Machine: `DAY → EVENING → NIGHT_REPLAY → MORNING → DAY`)
- `tests/e2e/full-loop.spec.ts` (Playwright-E2E-Test über einen kompletten Tag/Nacht-Zyklus)

---

## Anforderungen

1. **Tag-Phase (`day-controller.ts`):**
   - Junge bewegt sich per `WASD` / Pfeiltasten; Kamera folgt weich.
   - Bot folgt dem Jungen im Energiespar-Support-Modus (kein autonomer Kampf).
   - Taste `B`: Platziert einen Beacon (`B1`..`B3`) an der aktuellen Position.
   - Taste `F` (oder Auto-Pickup bei Nähe): Birgt ein `hardware_pickup`.
   - Gegner-Patrouillen patrouillieren auch tagsüber; Kontakt kostet HP (bei 0 HP Rückzug zum Camp).
2. **Boy-Tech-Gadgets (`docs/SPEC.md` §8):**
   - `gadget_visor`: Rendert Sichtkegel der Gegner und Marker-Pings auf unentdeckte `hardware_pickup`s.
   - `gadget_boots`: `Space` löst einen kurzen Dash mit temporärer Hazard-Immunität aus (3 s Cooldown).
   - `gadget_decoy`: `E` wirft einen EMP-Lockvogel, der Gegner im Umkreis von 10 m für 6 s anzieht.
3. **Abend-Werkbank & KI-Integration:**
   - Geborgene Hardware per Klick einbauen → `bot-rig.ts` zeigt das neue `.glb`-Modul sofort am Bot.
   - Textfeld für natürliche Spieler-Anweisung → ruft `compileBotScript` (Mock oder Live-LLM je nach `.env`) auf.
   - Zeigt das validierte Baustein-Skript als lesbare Regel-Karten an (inkl. Priorität verschieben / Regel löschen).
4. **Morgen-Payoff:**
   - Nach dem Nacht-Replay öffnet sich der Morgenbericht (`generateMorningReport`).
   - Patch-Vorschläge lassen sich per 1 Klick als nächste Anweisung in die Werkbank übernehmen.
   - Ressourcen können direkt in `gadget_visor`, `gadget_boots` und `gadget_decoy` investiert werden.

---

## Abnahmekriterien (Gate)

- [ ] `npm run verify` läuft komplett grün durch.
- [ ] `tests/e2e/full-loop.spec.ts` durchläuft automatisiert im Headless-Browser: Tag starten → Beacon setzen → Abend öffnen → Bot-Skript per Mock-KI kompilieren → Nacht-Replay abspielen → Morgenbericht prüfen → nächsten Tag starten (0 Console-Errors).
- [ ] Manuell spielbarer 3-Tage-Durchlauf funktioniert flüssig sowohl im Mock-Modus als auch mit einem lokalen OpenAI-kompatiblen LLM-Server.