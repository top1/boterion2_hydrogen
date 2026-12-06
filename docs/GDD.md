# Boy & Bot – Game Design Document (`GDD.md`)

> **Zweck:** Kreative Basis für Stimmung, Spielgefühl, Welt-Identität und den visuellen Stil.
> Technische Details und Datenverträge stehen in `docs/SPEC.md`.

---

## 1. Elevator Pitch

**Ein verletzlicher Junge. Ein klappriger Schrott-Bot. Eine Welt mit zwei Gesichtern.**

Tagsüber streift der Junge durch eine helle, freundliche und geheimnisvolle Welt, erkundet Ruinen, markiert Ziele und birgt alte Roboter-Teile. Doch sobald die Sonne untergeht, wird es draußen dunkel, kalt und lebensgefährlich – der Junge muss sich in seinem sicheren Unterschlupf (Hütte / Bunker / Höhle) verschanzen.

Nur sein Bot wagt sich in die Nacht hinaus. Ausgerüstet mit geborgener Hardware und gesteuert von Baustein-Skripten, die du gemeinsam mit einer lokalen KI schmiedest, farmt der Bot im Dunkeln wertvolle Kerne – und kehrt morgens mit Beute, Daten und einem ganz eigenen Einsatzbericht zurück. Was als unbeholfener Blechkasten beginnt, wächst zu einem mächtigen Partner heran, der den Jungen schließlich mit Tech-Gadgets ausrüstet und ihm die tiefsten Geheimnisse der Welt öffnet.

---

## 2. Die Kern-Säulen (Design Pillars)

1. **Der radikale Tag-/Nacht-Kontrast:**
   - **Tag:** Hell, warm, abenteuerlich, neugierig. Man will die Welt erkunden.
   - **Nacht:** Dunkel, unheimlich, angespannt. Der Unterschlupf ist dein warmer, sicherer Hafen – draußen herrscht die Dunkelheit, und nur der Lichtkegel deines Bots schneidet durch die Nacht.
2. **Echte Partnerschaft & Machtwechsel:**
   - Zu Beginn beschützt und repariert der Junge einen schwachen, halb blinden Bot.
   - Schritt für Schritt dreht sich die Dynamik: Der Bot wird zum technologischen Kraftpaket, das den Jungen mit neuen Gadgets (Scanner-Brille, Schub-Stiefel, EMP-Lockvogel) in Gebiete trägt, die er allein nie betreten könnte.
3. **Grenzen erzeugen Charakter:**
   - Der Bot ist kein allwissender Supercomputer. Erst durch fehlende Sensoren, blinde Flecken und harte Baustein-Regeln entstehen echte Geschichten, knappe Rettungen und lebendige Morgenberichte der lokalen KI.
4. **Morgens „Geschenke auspacken“:**
   - Das Herzgefühl des Spiels ist der Moment am Morgen: Das Tor zum Unterschlupf geht auf, der Bot rollt (oder humpelt) herein, liefert seinen Bericht ab – und jedes neue Teil verändert sichtbar sein Aussehen und sein Verhalten.

---

## 3. Look & Feel (Art Direction)

### Visuelle Inspiration
Eine Mischung aus zwei zeitlosen Klassikern, übersetzt in leichtgewichtiges Low-Poly-3D:
- **Spielzeug-Diorama & Lesbarkeit wie *Zelda: Link’s Awakening (Switch)*:** Klare, charmante Proportionen, leicht gekippte Top-Down-Perspektive, griffige Formen, sofort erkennbare Interaktionspunkte und eine Welt, die sich wie eine liebevoll gebaute Miniatur anfühlt.
- **Ausdrucksstarkes Cel-Shading / Flat-Shading wie *Zelda: The Wind Waker*:** Klare Schattenkanten, kräftige, harmonische Farbflächen statt fotorealistischer Textur-Unruhe. Starke Silhouetten und ausdrucksstarke, lesbare Effekte (Rauchwölkchen, Funken, leuchtende Scan-Ringe).

### Die zwei Licht-Welten

| Aspekt | TAG (Draußen mit dem Jungen) | NACHT (Bot allein draußen / Junge im Unterschlupf) |
|---|---|---|
| **Farbstimmung** | Hell, freundlich, einladend – warmes Sonnenlicht, sattes Grün/Sand, klarer Himmel | Tiefes Nachtblau bis Schwarz, dichter Bodennebel, kalte Schatten, unheimliche Stille |
| **Beleuchtung** | Weiches, warmes Sonnenlicht mit klaren Cel-Schatten | Extreme Kontraste: warmes Flackern im Unterschlupf vs. harter, schwenkender **Scheinwerferkegel** des Bots |
| **Akzente** | Bunte Ruinen, glitzernde Schrott-Haufen, leuchtende Beacons | Glühende Augen von Patrouillen/Wächtern, pulsierende Gefahrenfelder, hell strahlende Energiekerne |
| **Gefühl** | Entdeckerlust, Neugier, leichte Vorsicht | Spannung, Verletzlichkeit, „Hoffentlich hält das Skript!“ |

---

## 4. Der Unterschlupf (Hütte / Bunker / Höhle)

Der Unterschlupf im Zentrum der Welt ist mehr als ein Menü – er ist der **emotionale Anker** des Spiels:
- **Sicherheit bei Nacht:** Wenn es dunkel wird, bleibt der Junge drinnen. Durch ein kleines Fenster, einen Monitor oder am Kartentisch verfolgt er die Telemetrie und den Lichtkegel seines Bots.
- **Die Werkbank:** Hier werden geborgene Bot-Teile direkt an das 3D-Chassis geschraubt (sofort sichtbar an Kopf, Armen und Rücken) und die Tech-Gadgets für den Jungen gebaut.
- **Das Terminal (Lokale KI):** Der Ort, an dem du abends mit dem Bot sprichst, seine Strategie in Bausteine übersetzt und morgens seinen persönlichen Einsatzbericht liest. Mit besseren Prozessoren erwacht der Bot hier vom abgehackten Werkzeug zum echten Gesprächspartner.

---

## 5. Audio & Atmosphäre (Kurz-Leitbild)

- **Tag:** Luftige, freundliche Akustik – leichter Wind, Vogelzwitschern, sanfte Schritte, fröhliches mechanisches Piepsen des Bots.
- **Dämmerung:** Musik blendet aus, ein dumpfer Signalton oder das Schließen der Bunkertür markiert den Wechsel.
- **Nacht:** Tiefes, unheimliches Ambient-Brummen, metallisches Klacken der Bot-Schritte, das Surren des Scanners und bedrohliche Geräusche aus dem Dunkeln knapp außerhalb des Scheinwerferkegels.
- **Morgen:** Befreiender, warmer Akkord beim Öffnen des Unterschlupfs – der Moment der Belohnung.

---

## 6. Zusammenfassung der Spielschleife

```text
  [ TAG: Hell & Freundlich ]
  Junge erkundet die Welt, weicht Gefahren aus,
  setzt Beacons & birgt versteckte Bot-Hardware.
                │
                ▼
  [ ABEND: Sicherer Unterschlupf ]
  Hardware am 3D-Bot montieren + mit lokaler KI
  ein Baustein-Skript für die Nacht schmieden.
                │
                ▼
  [ NACHT: Dunkel & Gruselig ]
  Junge bleibt sicher drinnen. Bot zieht allein los;
  du verfolgst seinen Scheinwerferkegel im Replay.
                │
                ▼
  [ MORGEN: Payoff & Wachstum ]
  Bot liefert Beute & persönlichen KI-Bericht.
  Junge baut Tech-Gadgets -> neue Zonen am Tag!
```