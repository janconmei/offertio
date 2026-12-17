#!/bin/sh
# Writes .env with freshly generated passwords and keys. Run once per installation:
#
#   ./setup.sh                                 http://localhost:3000
#   ./setup.sh https://rechnungen.example.ch   the address people open in the browser
#
# An existing .env is never touched: its keys belong to the data in the database.
set -eu
cd "$(dirname "$0")"

url=${1:-http://localhost:3000}
url=${url%/}

if [ -e .env ]; then
	echo ".env gibt es schon. Einstellungen änderst du direkt in dieser Datei." >&2
	exit 1
fi
printf '%s\n' "$url" | grep -Eq '^https?://[A-Za-z0-9.-]+(:[0-9]+)?$' || {
	echo "Das ist keine gültige Adresse. Beispiel: https://rechnungen.example.ch" >&2
	exit 1
}
# Plain http means the browser speaks to Offertio directly, so it has to listen on that port.
case $url in
https://*) port=3000 ;;
http://*:*) port=${url##*:} ;;
*) port=80 ;;
esac
command -v openssl >/dev/null || {
	echo "openssl fehlt. Bitte zuerst installieren." >&2
	exit 1
}

b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }

# A long-lived key for one database role, signed with the secret of this installation.
token() {
	now=$(date +%s)
	head=$(printf '{"alg":"HS256","typ":"JWT"}' | b64url)
	body=$(printf '{"role":"%s","iss":"offertio","iat":%s,"exp":%s}' "$1" "$now" "$((now + 315360000))" | b64url)
	sig=$(printf '%s.%s' "$head" "$body" | openssl dgst -sha256 -hmac "$jwt_secret" -binary | b64url)
	printf '%s.%s.%s' "$head" "$body" "$sig"
}

jwt_secret=$(openssl rand -hex 32)
umask 077
sed \
	-e "s|^OFFERTIO_URL=.*|OFFERTIO_URL=$url|" \
	-e "s|^OFFERTIO_PORT=.*|OFFERTIO_PORT=$port|" \
	-e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" \
	-e "s|^JWT_SECRET=.*|JWT_SECRET=$jwt_secret|" \
	-e "s|^ANON_KEY=.*|ANON_KEY=$(token anon)|" \
	-e "s|^SERVICE_ROLE_KEY=.*|SERVICE_ROLE_KEY=$(token service_role)|" \
	.env.example >.env

cat <<TEXT
.env ist geschrieben. Bewahre eine Kopie auf: Ohne sie lässt sich ein Backup nicht wiederherstellen.

Weiter geht es mit:
  docker compose up -d
  ./admin.sh add-user du@example.ch

Danach öffnest du $url
TEXT
