#!/usr/bin/env bash
# Richtet den Notentracker auf einem Linux-Server ein: eigener Docker-Stapel mit eigenem
# Tailscale-Gerät "noten-tracking" und automatischen Updates. Mehrfach ausführbar. Als root starten.
set -euo pipefail

# Alles in einer Funktion: So läuft nichts Halbes, wenn der Download abbricht.
main() {
  local repo=https://github.com/hugoelegban/Notentracker.git
  local dir=/opt/stacks/notentracker
  local state=/var/lib/notentracker-update
  local marker=$state/tailscale-ok

  fail() { echo "FEHLER: $*" >&2; exit 1; }

  echo "== Notentracker einrichten auf: $(hostname)"
  [ "$(id -u)" = 0 ] || fail "Bitte mit sudo ausführen."
  for cmd in git docker flock systemctl tar; do
    command -v "$cmd" > /dev/null || fail "Programm '$cmd' fehlt."
  done
  docker compose version > /dev/null 2>&1 || fail "'docker compose' fehlt."

  if [ ! -d "$dir/.git" ]; then
    [ -e "$dir" ] && [ -n "$(ls -A "$dir")" ] && fail "$dir existiert schon und ist kein Git-Ordner."
    git clone --quiet "$repo" "$dir"
  fi

  cd "$dir"
  git fetch --quiet --tags --force origin
  local latest
  latest=$(git for-each-ref --count=1 --sort=-v:refname --format='%(refname:short)' 'refs/tags/v*')
  [ -n "$latest" ] || fail "Keine Version gefunden."
  git checkout --quiet --detach "$latest"

  # Die App läuft im Container als Benutzer 1000.
  mkdir -p data tailscale-state "$state"
  chown -R 1000:1000 data
  chmod 700 data tailscale-state

  # Beim ersten Mal braucht das neue Tailnet-Gerät einen Auth-Key.
  if [ ! -f "$marker" ]; then
    echo
    echo "Tailscale-Auth-Key nötig. Erstellen unter:"
    echo "  https://login.tailscale.com/admin/settings/keys  ->  Generate auth key"
    echo "  (Ephemeral AUS lassen)"
    local key=""
    # Direkt vom Terminal lesen, unsichtbar: Der Key landet nicht im Befehlsverlauf.
    read -rsp "Key einfügen und Enter: " key < /dev/tty || fail "Kein Terminal zum Eingeben des Keys."
    echo
    key=$(printf '%s' "$key" | tr -d '[:space:]')
    [[ $key =~ ^tskey-[A-Za-z0-9_-]+$ ]] || fail "Das sieht nicht wie ein Auth-Key aus (beginnt mit tskey-)."
    write_env TS_AUTHKEY "$key"
  fi

  install -m 755 deploy/notentracker-update /usr/local/bin/notentracker-update

  cat > /etc/systemd/system/notentracker-update.service << 'UNIT'
[Unit]
Description=Notentracker aktualisieren
Wants=network-online.target
After=network-online.target docker.service

[Service]
Type=oneshot
ExecStart=/usr/local/bin/notentracker-update
UNIT

  cat > /etc/systemd/system/notentracker-update.timer << 'UNIT'
[Unit]
Description=Notentracker alle 5 Minuten auf neue Versionen prüfen

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
UNIT

  systemctl daemon-reload
  echo "== Starte Version $latest"
  local started=ja
  /usr/local/bin/notentracker-update --force < /dev/null || started=nein
  systemctl enable --now notentracker-update.timer > /dev/null

  echo "== Warte auf die Anmeldung im Tailnet ..."
  if ! wait_for_tailscale; then
    docker compose logs --tail=15 tailscale || true
    if [ ! -f "$marker" ]; then write_env TS_AUTHKEY ""; fi
    fail "Tailscale ist nicht verbunden. Neuen Auth-Key erstellen und den Befehl noch einmal ausführen."
  fi
  touch "$marker"

  # Der Key wird nicht mehr gebraucht: entfernen und prüfen, dass es auch ohne läuft.
  if grep -q '^TS_AUTHKEY=.' .env 2> /dev/null; then
    write_env TS_AUTHKEY ""
    docker compose up -d --remove-orphans < /dev/null
    wait_for_tailscale || fail "Nach dem Neustart ist Tailscale nicht verbunden: docker compose logs tailscale"
  fi

  [ "$started" = ja ] || fail "Die App antwortet nicht. Protokoll: tail -n 20 /var/log/notentracker-update.log"

  local name
  name=$(docker compose exec -T tailscale tailscale status --json < /dev/null \
    | grep -m1 '"DNSName"' | cut -d'"' -f4 || true)
  echo
  echo "== FERTIG: https://${name%.}"
  echo "   Der erste Aufruf kann etwa eine Minute dauern (Zertifikat wird erstellt)."
  echo "   Empfohlen: im Tailscale-Admin beim Gerät 'noten-tracking' -> 'Disable key expiry'."
}

# Setzt eine Zeile in .env (leerer Wert entfernt sie); die Datei darf nur root lesen.
write_env() {
  (
    umask 077
    touch .env
    { grep -v "^$1=" .env || true; if [ -n "$2" ]; then echo "$1=$2"; fi; } > .env.neu
    mv .env.neu .env
  )
}

wait_for_tailscale() {
  for _ in $(seq 1 40); do
    docker compose exec -T tailscale tailscale status --json < /dev/null 2> /dev/null \
      | grep -q '"BackendState": *"Running"' && return 0
    sleep 3
  done
  return 1
}

main "$@"
