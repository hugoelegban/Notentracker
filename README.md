# Notentracker

Ein privater Notentracker für Handy und PC: Klassenarbeiten, Kurztests, mündliche Noten und mehr
eintragen, Gewichtung selbst festlegen und den aktuellen Gesamtschnitt sehen. Erreichbar nur in
deinem Tailscale-Netz.

## Was er kann

- **Übersicht:** Gesamtschnitt, Zeugnisschnitt, Schnitt der Hauptfächer, Verlauf, letzte Einträge
- **Fächer:** eigene Farben, Haupt-/Nebenfach, Gewicht im Gesamtschnitt, Import aus Datei
- **Noten:** Noten 1–6 mit Tendenzen oder Notenpunkte 0–15, Thema, Datum, doppelt/halb zählen
- **Bewertung:** Profile mit beliebigen Bereichen (z. B. schriftlich/mündlich) und Faktoren je Leistungsart
- **Wunschnoten-Rechner:** Was brauche ich in der nächsten Arbeit?
- **Schuljahre:** Fächer und Bewertung je Jahr, alte Jahre bleiben erhalten
- **Daten:** tägliche Sicherung, Export/Import, CSV-Tabelle, helles und dunkles Aussehen

## Schuljahre

Jedes Schuljahr (1. August bis 31. Juli) hat eigene Fächer, Noten und eine eigene Bewertung. Oben im
Auswahlfeld wechselst du das Jahr oder legst mit **+ Neues Jahr** das nächste an; Bewertung und Fächer
lassen sich übernehmen. Änderungen im neuen Jahr lassen alte Jahre unverändert. Ab August erinnert die
Übersicht daran.

## iPhone und iPad

Seite in Safari öffnen, auf **Teilen** tippen, **Zum Home-Bildschirm** wählen. Sicherungen und Tabellen
lassen sich über das Teilen-Menü speichern. Gedacht für iOS 16 oder neuer.

## Starten

Benötigt [Node.js](https://nodejs.org) ab Version 24. Zum Betrieb werden keine weiteren Pakete gebraucht.

```bash
npm start
```

Die App läuft dann auf <http://127.0.0.1:4000>.

| Einstellung | Standard | Bedeutung |
|---|---|---|
| `--port=…` oder `PORT` | `4000` | Port |
| `HOST` | `127.0.0.1` | Adresse. So lassen: Zugriff von außen macht Tailscale. |
| `DATA_DIR` | `./data` | Ordner für Datenbank und Sicherungen |
| `ALLOWED_HOSTS` | – | weitere erlaubte Hostnamen, durch Komma getrennt |

## Ohne Docker im Tailnet freigeben

```bash
tailscale serve --bg --https=4000 http://127.0.0.1:4000
```

Danach ist die App auf allen deinen Geräten unter `https://<rechnername>.<tailnet>.ts.net:4000`
erreichbar. Beenden: `tailscale serve --https=4000 off`.

Verwende **nicht** `tailscale funnel` – damit wäre die App öffentlich im Internet. Die App hat keine
eigene Anmeldung: Wer in deinem Tailnet ist (auch Personen, mit denen du den Rechner teilst), kann
die Noten sehen und ändern.

Unter Windows richtet `scripts/autostart.ps1` den automatischen Start ein (siehe Kopf der Datei).

## Auf einem Linux-Server mit Docker

Der Notentracker bekommt einen eigenen Docker-Stapel mit eigenem Tailscale-Gerät. Er ist dann unter
`https://noten-tracking.<tailnet>.ts.net` erreichbar; auf dem Server selbst wird kein Port geöffnet.

Voraussetzungen: Docker mit `docker compose`, `git`, `curl`, im Tailnet eingeschaltetes HTTPS und ein
frischer [Auth-Key](https://login.tailscale.com/admin/settings/keys) (nicht „ephemeral“). Ist das Image
nicht öffentlich, vorher `docker login ghcr.io` als root mit einem Token, das nur `read:packages` darf.

```bash
f=$(mktemp) && curl -fsSL https://raw.githubusercontent.com/hugoelegban/Notentracker/main/deploy/install.sh -o "$f" && sudo bash "$f"
```

Das Skript fragt einmal nach dem Auth-Key, legt `/opt/stacks/notentracker` an, startet beide Container
und richtet den Timer `notentracker-update.timer` ein. Der Key wird nach der Anmeldung wieder gelöscht.
Die Noten liegen in `/opt/stacks/notentracker/data`, die Tailscale-Anmeldung in `tailscale-state`.
Danach im Tailscale-Admin für `noten-tracking` den Ablauf des Schlüssels abschalten
(**Disable key expiry**).

| Aufgabe | Befehl auf dem Server |
|---|---|
| Sofort aktualisieren | `sudo notentracker-update` |
| Erneut einspielen, auch nach Fehler | `sudo notentracker-update --force` |
| Protokoll | `tail -n 30 /var/log/notentracker-update.log` |
| Status | `cd /opt/stacks/notentracker && sudo docker compose ps` |
| Logs der App | `cd /opt/stacks/notentracker && sudo docker compose logs --tail=50 notentracker` |
| Logs Tailscale | `cd /opt/stacks/notentracker && sudo docker compose logs --tail=50 tailscale` |
| Updates aus/an | `sudo systemctl disable --now notentracker-update.timer` / `… enable --now …` |

Vor jedem Update sichert das Skript den Datenordner nach `/var/lib/notentracker-update/` (die letzten
fünf). Antwortet eine neue Version nicht, läuft wieder die vorherige, und die fehlerhafte wird
übersprungen. Nicht direkt im Ordner auf dem Server programmieren: lokale Änderungen blockieren Updates.
Änderungen am Update-Skript selbst übernimmt erst ein erneuter Aufruf von `install.sh`.

## Neue Version veröffentlichen

1. Ändern und prüfen (`npm test`, `npm run test:ui`, `bash tests/update-script.sh`,
   `bash tests/install-script.sh`).
2. `version` in `package.json` anpassen.
3. Hochladen:

```bash
git add -A
git commit -m "Version X.Y.Z: kurze Beschreibung"
git tag -a vX.Y.Z -m "Version X.Y.Z"
git push origin main
git push origin vX.Y.Z
```

Der Workflow **Image bauen** testet, baut das Image, startet es zur Probe und lädt es nach
`ghcr.io/hugoelegban/notentracker`. Der Server holt es innerhalb von etwa 5 Minuten.

## Fächer importieren

Unter **Daten** eine CSV-, TXT- oder JSON-Datei auswählen. Beispiel: [`beispiele/faecher.csv`](beispiele/faecher.csv)

```text
Name;Farbe;Kürzel;Art;Gewicht
Mathematik;blau;M;Hauptfach;1
Biologie;#008300;Bio;Nebenfach;1
```

Nur der Name ist Pflicht. Farben gehen als deutscher Name oder `#RRGGBB`. Gibt es ein Fach schon,
wird es aktualisiert; Felder, die in der Datei fehlen, bleiben wie sie sind.

```json
{ "faecher": [ { "name": "Physik", "farbe": "türkis", "hauptfach": false } ] }
```

## So wird gerechnet

1. Jedes Fach nutzt ein Bewertungsprofil mit Bereichen und Anteilen.
2. Im Bereich: gewichtetes Mittel aller Noten (Faktor der Leistungsart × Faktor der einzelnen Note).
3. Fachschnitt: Bereiche nach ihrem Anteil. Bereiche ohne Noten zählen noch nicht mit.
4. Zeugnisnote: der auf zwei Stellen gerundete Schnitt wird auf eine ganze Note gerundet; bei genau
   ,50 gilt deine Einstellung.
5. Gesamtschnitt: Mittel der Fachschnitte nach Fachgewicht. Der Zeugnisschnitt nimmt stattdessen die
   gerundeten Zeugnisnoten.

Das Schuljahr beginnt am 1. August, das 2. Halbjahr standardmäßig am 1. Februar (einstellbar).

## Bundesländer

Vorlagen gibt es für Baden-Württemberg, Berlin, Bayern, Nordrhein-Westfalen und „eigene Regeln“.
Alles lässt sich ändern. Stand der Recherche: November 2026 – ohne Gewähr, verbindlich ist, was
Schule und Lehrkraft festlegen.

| Vorlage | Grundlage | Wie sicher |
|---|---|---|
| BW Klasse 5–10/11 | NVO §§ 5–10: ganze Zeugnisnoten, Lehrkraft gibt die Gewichtung bekannt | Abschrift einer Schulwebsite gelesen. Die Zahlen (2 : 1, 1 : 1, Test halb) sind **Vorschläge**. |
| BW Kursstufe | Notenpunkte | Gewichtung 60 : 40 / 50 : 50 ist ein **Vorschlag**. |
| Berlin Sek I | § 20 Abs. 4 Sek I-VO: schriftlich etwa die Hälfte | Verordnungstext gelesen (nichtamtliche Seite). Werte ohne Klassenarbeiten sind Vorschläge. |
| Berlin Oberstufe | § 15 Abs. 4 VO-GO: Klausuren ⅓ bzw. ½ | Verordnungstext gelesen (nichtamtliche Seite). |
| Bayern 5–11 | § 28 GSO: 2 : 1 bzw. 1 : 1 | Nur Suchergebnis-Auszüge. |
| Bayern Oberstufe | Schulaufgabe zu kleinen Nachweisen 1 : 1 | Nur Suchergebnis-Auszüge. |
| NRW | etwa gleichwertig | Nur Suchergebnis-Auszüge, teils Schulkonzepte. |

## Entwickeln und prüfen

```bash
npm install
npx playwright install chromium webkit
npm test          # Rechenlogik und Server
npm run test:ui   # Handy, Tablet, PC und iOS (WebKit), Screenshots in screenshots/
```

Die Prüfungen nutzen eigene Wegwerf-Daten und fassen `data/` nicht an.
