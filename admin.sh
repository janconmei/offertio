#!/bin/sh
# Looks after a Docker installation. Without arguments it lists what it can do.
set -eu
cd "$(dirname "$0")"

usage() {
	cat <<'TEXT'
./admin.sh add-user <e-mail>       Konto anlegen, zeigt das Passwort einmal an
./admin.sh set-password <e-mail>   neues Passwort vergeben
./admin.sh list-users              alle Konten anzeigen
./admin.sh backup                  Sicherung nach ./backups (hält Offertio kurz an)
./admin.sh restore <datei>         Sicherung zurückspielen, ersetzt alle Daten
TEXT
}

users() {
	key=$(sed -n 's/^SERVICE_ROLE_KEY=//p' .env)
	SERVICE_ROLE_KEY=$key docker compose exec -T -e SERVICE_ROLE_KEY web \
		node --input-type=module - "$@" <docker/users.mjs
}

volumes() { docker compose run --rm --no-deps -T volumes "$@"; }

case ${1:-} in
add-user | set-password | list-users) users "$@" ;;
backup)
	mkdir -p backups && chmod 700 backups
	file="offertio-$(date +%Y%m%d-%H%M%S).tar.gz"
	# Database and files must come from the same moment, and a running Postgres cannot be
	# copied file by file.
	# The traps come first: Offertio must start again even after Ctrl-C or a full disk.
	trap 'docker compose up -d' EXIT
	trap 'exit 130' INT TERM HUP
	docker compose stop
	volumes tar -czf "/backups/$file.part" -C /volumes db db-config files
	volumes mv "/backups/$file.part" "/backups/$file"
	echo "Gesichert: backups/$file"
	echo "Bewahre auch die Datei .env auf, ohne sie ist die Sicherung nutzlos."
	;;
restore)
	[ -f "${2:-}" ] || {
		usage >&2
		exit 1
	}
	if [ "${3:-}" != --yes ]; then
		printf 'Das ersetzt alle heutigen Daten. Weiter? (ja/nein) '
		read -r answer
		[ "$answer" = ja ] || exit 1
	fi
	mkdir -p backups
	# Nothing is deleted before the file has proven to be a complete backup.
	if ! gzip -t "$2" || ! tar -tzf "$2" | grep -x 'db/PG_VERSION' >/dev/null; then
		echo "Das ist keine vollständige Sicherung von Offertio: $2" >&2
		exit 1
	fi
	docker compose down
	volumes sh -c 'find /volumes/db /volumes/db-config /volumes/files -mindepth 1 -delete; tar -xzf - -C /volumes' <"$2"
	docker compose up -d
	echo "Zurückgespielt: $2"
	;;
*)
	usage
	[ $# -eq 0 ] || exit 1
	;;
esac
