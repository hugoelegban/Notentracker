#!/usr/bin/env bash
# Spielt deploy/notentracker-update mit nachgebautem Docker durch: Erstinstallation, Update,
# kaputte Version mit Rückfall, Überspringen, lokale Änderungen. Aufruf: bash tests/update-script.sh
set -euo pipefail
script="$(cd "$(dirname "$0")/.." && pwd)/deploy/notentracker-update"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/bin" "$work/state"
cat > "$work/bin/docker" << 'STUB'
#!/usr/bin/env bash
echo "docker $*" >> "$NT_CALLS"
[ "$1" = pull ] && [ -f "$NT_CALLS.nopull" ] && exit 1
# Die Gesundheitsabfrage im Container klappt nur, wenn die Version nicht als kaputt markiert ist.
if [ "$2" = exec ]; then ! grep -q 'kaputt' "$NT_DIR/inhalt"; exit; fi
exit 0
STUB
printf '#!/usr/bin/env bash\nexit 0\n' > "$work/bin/flock"
printf '#!/usr/bin/env bash\nexit 0\n' > "$work/bin/sleep"
chmod +x "$work"/bin/*

git init -q -b main "$work/origin"
release() {
  echo "$2 $1" > "$work/origin/inhalt"
  printf 'data/\n.env\n' > "$work/origin/.gitignore"
  git -C "$work/origin" add -A
  git -C "$work/origin" -c user.name=t -c user.email=t@example.invalid commit -qm "$1"
  git -C "$work/origin" tag "$1"
}
release v1.0.1 gut
git clone -q "$work/origin" "$work/app"
mkdir "$work/app/data" && echo noten > "$work/app/data/noten.db"

export PATH="$work/bin:$PATH" NT_DIR="$work/app" NT_STATE="$work/state" NT_LOG="$work/log" NT_CALLS="$work/calls" NT_TRIES=2
run() { bash "$script" "$@" > /dev/null; }
expect() { [ "$2" = "$3" ] || { echo "FEHLER $1: erwartet '$3', ist '$2'"; cat "$work/log"; exit 1; }; echo "ok  $1"; }
version() { cat "$work/state/current"; }

touch "$work/calls.nopull"; run
expect "Image fehlt: nichts wird gestartet" "$(cat "$work/state/current" 2> /dev/null || echo keine)" keine
rm "$work/calls.nopull"; run
expect "Erstinstallation" "$(version)" v1.0.1
expect "Version steht in .env" "$(grep APP_VERSION "$work/app/.env")" APP_VERSION=v1.0.1

: > "$work/calls"; run
expect "Nichts Neues: kein Docker-Aufruf" "$(wc -l < "$work/calls" | tr -d ' ')" 0

echo "TS_AUTHKEY=bleibt" >> "$work/app/.env"
release v1.0.2 gut; release v1.0.10 gut; run
expect "Andere Zeilen in .env bleiben" "$(grep TS_AUTHKEY "$work/app/.env")" TS_AUTHKEY=bleibt
expect "Neueste Version nach Zahlen sortiert" "$(version)" v1.0.10
expect "Noten vorher gesichert" "$(tar -tzf "$work/state/daten-vor-v1.0.10.tar.gz" | grep -c noten.db)" 1

release v1.1.0 kaputt
if run; then echo "FEHLER: kaputte Version meldet Erfolg"; exit 1; fi
expect "Rückfall auf vorherige Version" "$(version)" v1.0.10
expect "Rückfall in .env" "$(grep APP_VERSION "$work/app/.env")" APP_VERSION=v1.0.10
: > "$work/calls"; run
expect "Kaputte Version wird übersprungen" "$(wc -l < "$work/calls" | tr -d ' ')" 0

release v1.1.1 gut; run
expect "Reparierte Version wird eingespielt" "$(version)" v1.1.1

release v1.2.0 gut; echo geändert >> "$work/app/inhalt"
if run; then echo "FEHLER: lokale Änderung ignoriert"; exit 1; fi
expect "Lokale Änderungen blockieren" "$(version)" v1.1.1
expect "Noten unangetastet" "$(cat "$work/app/data/noten.db")" noten
echo "Alle Fälle bestanden."
