# Notentracker

Private Web-App (Deutsch) zum Verfolgen von Schulnoten, erreichbar nur über Tailscale. Details: README.md.

## Aufbau
- `public/js/model.js` Datenmodell, Bundesland-Vorlagen, Parser, Prüfungen (Browser und Server)
- `public/js/calc.js` alle Berechnungen (reine Funktionen)
- `public/js/views/`, `forms.js`, `ui.js`, `chart.js` Oberfläche ohne Framework und ohne Build
- `server/` Node-HTTP-Server mit `node:sqlite`, keine Laufzeit-Abhängigkeiten
- `data/` echte Noten und Sicherungen (nicht im Git, nicht für Tests benutzen)

## Regeln
- Port 4000 (auf 3000 läuft etwas anderes). Server nur auf 127.0.0.1; Freigabe per `tailscale serve --https=4000`, nie `funnel`.
- Vor jeder Veröffentlichung und vor jedem GitHub-Upload: `npm test` und `npm run test:ui`, danach die
  Screenshots wirklich ansehen (Handy, 320 px, Tablet, PC, hell und dunkel).
- Nutzereingaben nie als HTML einfügen; die Content-Security-Policy bleibt ohne `unsafe-inline`.
- Dateien mit deutschen Anführungszeichen nicht über PowerShell-Strings ändern (`„` beendet dort Strings).
- Veröffentlichen: Version in `package.json`, Tag `vX.Y.Z` pushen; Actions baut das Image, der Server
  aktualisiert sich selbst (siehe README). Bei Änderungen in `deploy/` auch `bash tests/update-script.sh`.
- Das Repository ist öffentlich lesbar: keine Servernamen, Adressen oder Noten hineinschreiben.
