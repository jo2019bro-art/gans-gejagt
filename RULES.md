# Projekt-Regeln: gans-gejagt.fun

> **Verbindliche Arbeitsregel (ab sofort):**
> Vor jeder größeren Änderung muss diese Datei (`RULES.md`) automatisch gelesen werden. Jede geplante Änderung ist gegen die folgenden Regeln zu prüfen. **Bestehende Regeln dürfen niemals ohne ausdrückliche Rückfrage überschrieben, aufgeweicht oder entfernt werden.**

---

## 1. Projekt-Identität & Mobile-First Smartphone-Darstellung
- **App:** Mobile-first PWA **„gans-gejagt.fun“** zum Entdecken und Sammeln von Gänse-Graffitis in **Siegburg & Hennef**.
- **Struktur:** Reine statische Webapp ohne Build-Step:
  - `index.html`, `styles.css`, `app.js`, `manifest.json`, `sw.js`
  - App-Icons in `icons/` (`icon.svg`, `icon-192.png`, `icon-512.png`)
  - Datenbank-Schema in `supabase_setup.sql`
- **Verbindliche Handy-Darstellung (Smartphone-Container):**
  - Die Webapp ist immer als echte Handy-Version (ca. `390 px` Breite, Smartphone-Proportionen, Bottom-Sheets & Bottom-Navigation) gestaltet und optimiert.
  - **Desktop / Lokale Vorschau:** Zentriert in einem sauberen Smartphone-Rahmen / App-Container (`max-width: 430px`, `100vh` Höhe, leichter Schatten und dezenter Rahmen auf einem ruhigen dunklen Hintergrund). Alle Overlays (Header, Bottom-Nav, Modals/Bottom-Sheets, Toasts, Lightbox, Loader) bleiben sauber innerhalb dieses Containers.
  - **Echte Smartphones:** Füllt automatisch die vollen `100%` Bildschirmbreite und `100dvh` Höhe ohne zusätzlichen Desktop-Rahmen.
- **Service Worker (`sw.js`):**
  - Cache-Name (`CACHE_NAME`) bei relevanten Asset-Änderungen hochzählen.
  - Supabase-API-, Auth- und Storage-Requests niemals cachen.

---

## 2. Verbindliches Design-System („British Racing Green & Champagne“)

Das gesamte UI (CSS, JS, HTML-Meta-Tags, `manifest.json`, Icons) folgt strikt der **British Racing Green & Champagne**-Palette:

| Element / Rolle | Farbe | Hex / Wert |
|---|---|---|
| Hauptfarbe: Header, dunkle UI-Flächen, Badges, Bottom-Nav | Deep British Racing Green | `#0B3C26` |
| Akzentfarbe: CTAs, Highlights, Entdecker-Badge, **Gans mit Spruch** | Champagner-Gold | `#D4AF37` |
| Sekundärfarbe: Nebenbuttons, Matt-Elemente, **Gans ohne Spruch** | Matt-Silber | `#C0C0C0` |
| Hintergrund, Karten, Modals, Filter-Chips | Warmes Creme-Weiß | `#F7F5F0` |
| Live-GPS-Standort | Blauer pulsierender Punkt | `#2563EB` |

- **Striktes Farb-Verbot:** **Keine alten lila, gelben oder orangenen Rest-Farben** irgendwo in CSS, JS, HTML, Manifest oder Icons!

---

## 3. Karten-Regeln (Leaflet.js)
- **Zentrum & Zoom:** Standardmäßig zentriert auf Siegburg/Hennef (`[50.795, 7.210]`, Zoom `13`).
- **Kartenlayer:**
  - **CartoDB Positron** (`https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png`, mit `?key=...` sobald `CARTO_API_KEY` in `app.js` gesetzt ist).
  - **Fallback ohne CARTO-Key:** Hell entsättigte OpenStreetMap-Kacheln im Positron-Look (CSS-Filter ausschließlich auf `.leaflet-tile-pane`, sodass Pins und UI kräftig bleiben), um das CARTO-Wasserzeichen `API KEY REQUIRED` zu vermeiden.
- **Pflicht-Kartenfunktionen:**
  - Live-Standort (blauer pulsierender Punkt + Genauigkeitskreis + Zentrieren-Button).
  - Filter-Chips: **Alle**, **Mit Spruch**, **Ohne Spruch** (mit Live-Zählern).
  - Legende für beide Gänse-Arten inkl. Punkte-Kurzinfo.

---

## 4. Spielmechanik: Pionier vs. Sammler, Gänse-Anzahl, Jahr, 100m-Warnung & Rangliste
- **Rollen, Gänse-Arten & Punktesystem:**
  - **Pionier** (meldet eine Gans zuerst): Basis **10 Pkt.**
  - **Sammler** (Check-in auf bestehende Gans): Basis **1 Pkt.**
  - **Multiplikator Gänse-Anzahl (`goose_count`, Standard `1`):** Sind mehrere Gänse auf dem Foto, vervielfachen sich die Punkte entsprechend (`× Anzahl`, einstellbar per Scrollrad-Picker).
  - **2 Gänse-Arten (`has_quote`):**
    - **Ohne Spruch** (`has_quote = false`, Faktor `×1`): Pionier **10 × Anzahl Pkt.** / Sammler **1 × Anzahl Pkt.** (Matt-Silber `#C0C0C0` Pin mit `#0B3C26` Rand/Icon)
    - **Mit Spruch** (`has_quote = true`, Faktor `×2`): Pionier **20 × Anzahl Pkt.** / Sammler **2 × Anzahl Pkt.** (Champagner-Gold `#D4AF37` Pin mit `#0B3C26` Rand/Icon; Spruch-Text ist Pflicht)
- **Graffiti-Jahr (`graffiti_year`, optional):**
  - Falls auf dem Graffiti ein Jahr zu sehen ist, kann es beim Melden optional eingetragen und dauerhaft an der jeweiligen Gans gespeichert & angezeigt werden.
- **100m-Duplikat-Warnung:**
  - Beim Melden einer neuen Gans wird automatisch der Umkreis von **100 Metern** (Haversine-Distanz) geprüft.
  - Gibt es bereits eine Gans innerhalb von `100 m`, erscheint eine deutliche Warnung mit Entfernung, direktem Sprung zur bestehenden Gans („Als Sammler öffnen“) und ausdrücklicher Bestätigungspflicht, falls es sich wirklich um eine neue Gans handelt.
- **Alle 3 Fund-Wege müssen stets funktionieren:**
  1. **„+ Neue Gans entdeckt“** (Live-GPS mit Fallback auf Kartenmitte).
  2. **Manueller Pin** per Long-Press / Klick auf die Karte (inkl. Pin-Modus).
  3. **Bestehende Gans anklicken → „Als Sammler hinzufügen“** (Check-in).
- **Doppel-Check-in ausgeschlossen:**
  - Jeder Nutzer kann jede Gans maximal einmal als Sammler checken (`UNIQUE(goose_id, user_id)`).
  - Der Pionier einer Gans kann keinen zusätzlichen Sammler-Check-in auf seine eigene Entdeckung erstellen.
- **Leaderboard:**
  - Sortiert nach Gesamtpunkten (absteigend), mit Anzeige von **Punkten**, **Pionier-Funden**, **Spruch-Gänsen** und **Sammler-Funden**.

---

## 5. Foto-, Komprimierungs- & EXIF-Regeln
- **Foto-Pflicht bei Neuentdeckung:** Um eine neue Gans als entdeckt zu melden, ist ein Foto **zwingend notwendig** (Frontend-Validierung + UI-Pflichtfeld + `geese.photo_url NOT NULL` in der Datenbank).
- **Check-in-Foto:** Optional (`checkins.photo_url` nullable).
- **Kamera & Galerie erlaubt:** Foto-Inputs nutzen `<input type="file" accept="image/*">` — **niemals** `capture="environment"` setzen!
- **Clientseitige Komprimierung:** Alle hochgeladenen Fotos werden vor dem Upload per HTML5 `<canvas>` komprimiert auf **max. 1000 px** (längste Seite, Seitenverhältnis beibehalten) als **75 % JPEG** (`image/jpeg`, `0.75`).
- **Automatische EXIF-GPS-Erkennung:** Via **exifr** (CDN) **vor** der Canvas-Komprimierung auslesen und bei vorhandenen Koordinaten als Standort-Vorschlag im Formular anbieten.

---

## 6. Supabase, Auth & Sicherheit
- **Backend:** Live Supabase-Projekt (`https://xhbrcjoejtmzgtnfgidi.supabase.co`), kein `localStorage`-Fallback im Produktivbetrieb.
- **Storage Bucket:** `goose-photos` (öffentlich lesbar, Upload/Löschen nur eingeloggt im eigenen Ordner `<user_id>/...`).
- **Auth:** Echte Supabase-Authentifizierung mit **E-Mail + Passwort + Username** (`profiles`-Verknüpfung inkl. `handle_new_user`-Trigger).
- **Berechtigungen (RLS verbindlich aktiviert):**
  - `profiles`, `geese`, `checkins` & `leaderboard`-View: **öffentlich lesbar** (`anon`, `authenticated`).
  - Neue Gänse melden, Check-ins erstellen & Foto-Uploads: **nur eingeloggt** (`authenticated`, nur eigene Einträge/Fotos).
  - Löschen/Bearbeiten nur für eigene Einträge (`auth.uid()`).
- **Datenbank-Schema (`supabase_setup.sql`):**
  - `profiles` (`id`, `username` unique)
  - `geese` (inkl. `has_quote`, `goose_count`, `graffiti_year`, `photo_url NOT NULL`)
  - `checkins` (inkl. `UNIQUE(goose_id, user_id)` und RLS-Prüfung, dass `discovered_by <> auth.uid()`)

---

## 7. Robustheit & Code-Qualität
- **Lade-Zustände:** Lade-Spinner beim Initialisieren, GPS-Abfragen sowie Inline-Spinner in Submit-Buttons.
- **Doppel-Submit-Schutz:** Submit-Buttons während Upload, Auth oder Check-in zwingend deaktivieren (`disabled = true`) und im `finally`-Block zuverlässig wieder aktivieren.
- **Fehlerbehandlung:** Saubere, verständliche Toast-Meldungen auf Deutsch (kein stilles Verschlucken von Fehlern).
- **Sicherheit:** Alle nutzergenerierten Texte (Usernames, Sprüche, Titel) vor HTML-Rendering sauber escapen (`escapeHtml`).
