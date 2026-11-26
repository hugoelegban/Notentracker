#!/usr/bin/env bash
# Richtet den Notentracker auf einem Linux-Server ein (Docker, automatische Updates).
# Mehrfach ausführbar. Als root starten.
set -euo pipefail

# Alles in einer Funktion: So läuft bei "curl | bash" nichts, wenn der Download abbricht.
main() {
  local repo=https://github.com/hugoelegban/Notentracker.git
  local dir=/opt/stacks/notentracker

  fail() { echo "FEHLER: $*" >&2; exit 1; }

  echo "== Notentracker einrichten auf: $(hostname)"
  [ "$(id -u)" = 0 ] || fail "Bitte mit sudo ausführen."
  for cmd in git docker curl flock systemctl ss tar; do
    command -v "$cmd" > /dev/null || fail "Programm '$cmd' fehlt."
  done
  docker compose version > /dev/null 2>&1 || fail "'docker compose' fehlt."

  if [ ! -d "$dir/.git" ]; then
    if ss -ltn | awk '{print $4}' | grep -qE '[:.]4000$'; then
      fail "Port 4000 ist auf diesem Server schon belegt."
    fi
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
  mkdir -p data
  chown -R 1000:1000 data
  chmod 700 data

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
  /usr/local/bin/notentracker-update --force || echo "Der erste Start hat nicht geklappt, siehe Meldung oben."
  systemctl enable --now notentracker-update.timer > /dev/null

  echo
  if curl -fsS --max-time 5 http://127.0.0.1:4000/api/health > /dev/null 2>&1; then
    echo "== FERTIG: Der Notentracker läuft auf $(hostname), Port 4000 (nur lokal)."
    echo "   Im Tailnet freigeben:  sudo tailscale serve --bg --https=4000 http://127.0.0.1:4000"
  else
    echo "== NOCH NICHT FERTIG. Der Timer versucht es alle 5 Minuten erneut."
    echo "   Protokoll: tail -n 20 /var/log/notentracker-update.log"
    exit 1
  fi
}

main "$@"
