#!/usr/bin/env bash
# Spielt deploy/install.sh mit nachgebauten Programmen durch (ohne root, ohne Docker):
# gültiger Key, abgelehnter Key und zweiter Aufruf. Aufruf: bash tests/install-script.sh
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/units" "$work/usrbin"

# Pfade in den Wegwerf-Ordner umbiegen und den Key aus einer Datei statt vom Terminal lesen.
sed -e "s#/opt/stacks/notentracker#$work/app#g" \
    -e "s#/var/lib/notentracker-update#$work/state#g" \
    -e "s#/etc/systemd/system#$work/units#g" \
    -e "s#/usr/local/bin/notentracker-update#$work/usrbin/update#g" \
    -e "s#< /dev/tty#< \"$work/key\"#" \
    "$root/deploy/install.sh" > "$work/install.sh"

stub() { printf '#!/usr/bin/env bash\n%s\n' "$2" > "$work/bin/$1"; chmod +x "$work/bin/$1"; }
stub id 'echo 0'
stub chown 'exit 0'
stub systemctl 'exit 0'
stub flock 'exit 0'
stub sleep 'exit 0'
stub install "printf '#!/usr/bin/env bash\\nexit 0\\n' > '$work/usrbin/update'; chmod +x '$work/usrbin/update'"
stub docker "case \"\$*\" in
  *'status --json'*) if [ -f '$work/rejected' ]; then echo '\"BackendState\": \"NeedsLogin\",'; else
      printf '\"BackendState\": \"Running\",\\n\"DNSName\": \"noten-tracking.beispiel.ts.net.\",\\n'; fi ;;
esac"

git init -q -b main "$work/origin"
mkdir "$work/origin/deploy"; echo x > "$work/origin/deploy/notentracker-update"
git -C "$work/origin" add -A
git -C "$work/origin" -c user.name=t -c user.email=t@example.invalid commit -qm x
git -C "$work/origin" tag v9.9.9
git clone -q "$work/origin" "$work/app"

export PATH="$work/bin:$PATH"
check() { if eval "$2"; then echo "ok  $1"; else echo "FEHLER $1"; cat "$work/out"; exit 1; fi; }
run() { bash "$work/install.sh" > "$work/out" 2>&1; }

echo "kein-key" > "$work/key"
check "Falsche Eingabe wird abgelehnt" '! run && grep -q "nicht wie ein Auth-Key" "$work/out"'

echo "tskey-auth-abgelehnt123" > "$work/key"; touch "$work/rejected"
check "Abgelehnter Key meldet Fehler" '! run && grep -q "nicht verbunden" "$work/out"'
check "Abgelehnter Key wird entfernt" '! grep -q TS_AUTHKEY "$work/app/.env"'
check "Beim nächsten Mal wird neu gefragt" '[ ! -f "$work/state/tailscale-ok" ]'

rm "$work/rejected"; echo "tskey-auth-gut123" > "$work/key"
check "Gültiger Key: fertig mit Adresse" 'run && grep -q "https://noten-tracking.beispiel.ts.net$" "$work/out"'
check "Key nach der Anmeldung gelöscht" '! grep -q TS_AUTHKEY "$work/app/.env"'
check "Key nie ausgegeben" '! grep -q tskey-auth "$work/out"'

rm "$work/key"
check "Zweiter Aufruf fragt nicht nach dem Key" 'run && ! grep -q "Auth-Key nötig" "$work/out"'
echo "Alle Fälle bestanden."
