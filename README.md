# GeoLearnr

<p align="center">
  <img src="assets/icons/icon-128.png" width="96" height="96" alt="GeoLearnr Icon">
</p>

GeoLearnr ist eine Chrome-/Edge-Browsererweiterung für GeoGuessr-Lernen. Das Side Panel macht Meta-Hinweise aus dem Workspace schnell durchsuchbar und filterbar: Bollards, Rifts, Sidewalks und Post Boxes können nach Kontinent, Land und ihren jeweiligen Eigenschaften eingegrenzt werden.

<p align="center">
  <img src="assets/images/03ecabd1b3-bollard-235.jpg" width="520" alt="GeoLearnr Beispielbild eines Bollards">
</p>

## Features

- Side Panel für Chrome und Edge, das per Extension-Icon geöffnet wird.
- Filterbare Datensätze für Bollards, Rifts, Sidewalks und Post Boxes.
- Suche über Länder, Kontinente, Eigenschaften, Typen, Seltenheiten, Bildquellen und Notizen.
- Klickbare Weltkarte mit Zoom, Verschieben und Treffer-Heatmap pro Land.
- Alternative Länderliste für Länder ohne passende Kartengeometrie oder für schnelles Scannen.
- Persistente Filter, aktive Kategorie, Karten-/Listenansicht und Theme-Auswahl.
- Helles, dunkles und systemabhängiges Farbschema.
- Ergebnis-Karten mit Bild, Land, Meta-Tags und Google-Maps-Link, falls vorhanden.

<p align="center">
  <img src="assets/images/3fb85447ad-bollard-873.jpg" width="520" alt="GeoLearnr Beispielbild für GeoGuessr-Meta">
</p>

## Screenshots

<p align="center">
  <img src="images/img-1.png" width="260" alt="GeoLearnr Screenshot 1">
  <img src="images/img-2.png" width="260" alt="GeoLearnr Screenshot 2">
  <img src="images/img-3.png" width="260" alt="GeoLearnr Screenshot 3">
</p>

## Datenumfang

Die aktuelle generierte Datendatei enthält vier Elementtypen:

| Element | Einträge | Quelltreffer | Länder |
| --- | ---: | ---: | ---: |
| Bollards | 919 | 4549 | 106 |
| Rifts | 167 | 167 | 61 |
| Sidewalks | 56 | 91 | 44 |
| Post Boxes | 317 | 712 | 103 |

Zusammen deckt GeoLearnr 1459 eindeutige Einträge aus 5519 Quelltreffern ab. Die Weltkarte wird aus `src/data/world.generated.json` geladen und enthält aktuell 106 direkt zugeordnete Länder plus Hintergrundgeometrien.

<p align="center">
  <img src="assets/images/213eb36470-bollard-245.jpg" width="260" alt="GeoLearnr Beispielbild Bollard 1">
  <img src="assets/images/d65f580010-bollard-323.jpg" width="260" alt="GeoLearnr Beispielbild Bollard 2">
</p>

## Installation als entpackte Erweiterung

1. `chrome://extensions` oder `edge://extensions` öffnen.
2. Entwicklermodus aktivieren.
3. `Entpackte Erweiterung laden` auswählen.
4. Diesen Ordner auswählen: `GeoLearnr/Browser Erweiterung`.
5. Auf das GeoLearnr-Icon klicken, um das Side Panel zu öffnen.

Chrome 114 oder neuer wird benötigt, weil GeoLearnr die `sidePanel`-API verwendet.

## Bedienung

- Oben zwischen `Bollards`, `Rifts`, `Sidewalks` und `Post Boxes` wechseln.
- Im Suchfeld nach Land, Eigenschaft, Typ, Seltenheit oder Notiz suchen.
- `Esc` im Suchfeld leert die Suche des aktuell gewählten Elements.
- Kontinente und Länder können kombiniert werden.
- Eigenschaften werden je nach Element gemeinsam ausgewertet, damit mehrere ausgewählte Eigenschaften gleichzeitig passen müssen.
- In der Länderauswahl kann zwischen `Karte` und `Liste` gewechselt werden.
- `Zurücksetzen` entfernt Suche und Filter des aktuellen Elements, behält aber Theme und Element-Auswahl.

## Daten aktualisieren

```bash
node tools/generate-geolearnr-data.mjs
```

Der Befehl ist für die Ausführung aus diesem Ordner gedacht. Das Skript liest die Workspace-Ordner `Bollards`, `Rifts`, `Sidewalks` und `Post Boxes` ein und schreibt `src/data/geolearnr.generated.json`.

Die lokalen Bilder liegen unter `assets/images`. Falls ein Eintrag kein lokales Bild hat, verwendet GeoLearnr die externe Bild-URL aus den Quelldaten.

## Icon

Das Custom Icon liegt als Vektorquelle und in den drei vom Manifest genutzten PNG-Größen vor:

- [SVG-Quelle](assets/icons/icon.svg)
- [16x16 PNG](assets/icons/icon-16.png)
- [48x48 PNG](assets/icons/icon-48.png)
- [128x128 PNG](assets/icons/icon-128.png)

## Projektstruktur

```text
Browser Erweiterung/
  manifest.json
  service-worker.js
  images/
    img-1.png
    img-2.png
    img-3.png
  assets/
    icons/
      icon.svg
      icon-16.png
      icon-48.png
      icon-128.png
    images/
  sidepanel/
    sidepanel.html
    sidepanel.css
    sidepanel.js
  src/data/
    geolearnr.generated.json
    world.generated.json
  tools/
    generate-geolearnr-data.mjs
```

## Berechtigungen

GeoLearnr verwendet nur die Berechtigungen `storage` und `sidePanel`.

- `storage`: speichert Filterzustand, aktive Ansicht und Theme lokal im Browser.
- `sidePanel`: öffnet die Erweiterung als Side Panel.

## Browser-Erweiterungsbeschreibung

GeoLearnr hilft beim strukturierten Lernen von GeoGuessr-Meta. Die Erweiterung öffnet ein Side Panel mit filterbaren visuellen Hinweisen zu Bollards, Rifts, Sidewalks und Post Boxes. Nutzer können nach Kontinenten, Ländern, Eigenschaften, Typen und Seltenheiten filtern, per Weltkarte passende Länder eingrenzen und die Ergebnisse als Bildkarten mit relevanten Tags und Google-Maps-Links durchsuchen.

GeoLearnr ist für schnelle Wiederholung, gezieltes Nachschlagen und den Aufbau eines visuellen GeoGuessr-Gedächtnisses gedacht. Alle Filter bleiben lokal gespeichert, sodass die letzte Lernansicht beim nächsten Öffnen wieder verfügbar ist.
