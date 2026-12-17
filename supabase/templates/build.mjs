/**
 * Builds the auth e-mail templates of Supabase from one shared layout:
 *
 *   node supabase/templates/build.mjs
 *
 * The HTML files next to this script are what goes into Supabase (Authentication >
 * Emails). `{{ .ConfirmationURL }}` and friends are Supabase's Go template variables and
 * must stay exactly as written. E-mail clients need tables and inline styles; web fonts
 * and SVG do not work reliably, so the layout uses system fonts and a PNG logo.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

const BLUE = '#013364';
const INK = '#151b26';
const MUTED = '#5f6b7c';
const LINE = '#e3e7ee';
const CANVAS = '#f4f6f9';
const FONT =
	"-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
// The instance's own logo: Supabase fills in its Site URL, which is where the app runs.
const LOGO = '{{ .SiteURL }}/favicon-192.png';

const SAME_BROWSER = 'Öffne den Link am besten im gleichen Browser, in dem du gestartet hast.';

/** One e-mail: one heading, one short text, one button. */
export const TEMPLATES = {
	magic_link: {
		subject: 'Dein Anmeldelink für Offertio',
		preheader: 'Ein Klick, und du bist angemeldet.',
		heading: 'Willkommen zurück',
		text: 'Klick auf den Knopf, und du bist bei Offertio angemeldet. Ein Passwort brauchst du nicht.',
		button: 'Jetzt anmelden',
		note: `Der Link funktioniert einmal und ist nur kurze Zeit gültig. ${SAME_BROWSER}`,
		ignore: 'Du wolltest dich gar nicht anmelden? Dann kannst du diese E-Mail einfach ignorieren.'
	},
	confirmation: {
		subject: 'Bestätige deine E-Mail-Adresse für Offertio',
		preheader: 'Noch ein Klick, dann kann es losgehen.',
		heading: 'Schön, dass du da bist',
		text: 'Bestätige kurz deine E-Mail-Adresse. Danach bist du angemeldet und kannst deine erste Offerte oder Rechnung schreiben.',
		button: 'E-Mail-Adresse bestätigen',
		note: `Der Link funktioniert einmal und ist nur kurze Zeit gültig. ${SAME_BROWSER}`,
		ignore:
			'Du hast dich nicht bei Offertio registriert? Dann kannst du diese E-Mail einfach ignorieren.'
	},
	recovery: {
		subject: 'Zurück in dein Offertio-Konto',
		preheader: 'Mit einem Klick bist du wieder angemeldet.',
		heading: 'Passwort vergessen? Kein Problem',
		text: 'Klick auf den Knopf, und du bist wieder bei Offertio angemeldet, ganz ohne Passwort.',
		button: 'Wieder anmelden',
		note: `Der Link funktioniert einmal und ist nur kurze Zeit gültig. ${SAME_BROWSER}`,
		ignore:
			'Du hast das nicht angefordert? Dann ignoriere diese E-Mail. Dein Konto bleibt, wie es ist.'
	},
	email_change: {
		subject: 'Bestätige deine neue E-Mail-Adresse',
		preheader: 'Ein Klick, und deine neue Adresse gilt.',
		heading: 'Neue E-Mail-Adresse bestätigen',
		text: 'Du möchtest dich künftig mit <strong>{{ .NewEmail }}</strong> bei Offertio anmelden. Bestätige die Änderung mit einem Klick.',
		button: 'Neue Adresse bestätigen',
		note: 'Der Link funktioniert einmal und ist nur kurze Zeit gültig.',
		ignore:
			'Du hast keine Änderung verlangt? Dann ignoriere diese E-Mail. Deine bisherige Adresse bleibt gültig.'
	},
	invite: {
		subject: 'Du wurdest zu Offertio eingeladen',
		preheader: 'Nimm die Einladung mit einem Klick an.',
		heading: 'Du bist eingeladen',
		text: 'Jemand hat dich zu Offertio eingeladen, dem Tool für Offerten, Rechnungen und Zeiterfassung. Nimm die Einladung an, und du bist dabei.',
		button: 'Einladung annehmen',
		// Nobody asked for an invitation in this browser, so it carries a token of its own
		// (apps/web/src/routes/auth/confirm).
		link: '{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=invite',
		note: 'Der Link funktioniert einmal und ist nur kurze Zeit gültig.',
		ignore: 'Du kennst den Absender nicht? Dann kannst du diese E-Mail einfach ignorieren.'
	},
	reauthentication: {
		subject: 'Dein Bestätigungscode für Offertio',
		preheader: 'Gib diesen Code in Offertio ein.',
		heading: 'Dein Bestätigungscode',
		text: 'Gib diesen Code in Offertio ein, um fortzufahren:',
		code: '{{ .Token }}',
		note: 'Der Code ist nur kurze Zeit gültig.',
		ignore:
			'Du hast keinen Code verlangt? Dann ignoriere diese E-Mail und gib den Code niemandem weiter.'
	}
};

const link = (t) => t.link ?? '{{ .ConfirmationURL }}';

function action(t) {
	if (t.code) {
		return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;">
								<tr>
									<td style="background-color:${CANVAS};border:1px solid ${LINE};border-radius:14px;padding:16px 28px;font-family:${FONT};font-size:30px;line-height:36px;font-weight:700;letter-spacing:6px;color:${BLUE};">${t.code}</td>
								</tr>
							</table>`;
	}
	return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;">
								<tr>
									<td align="center" bgcolor="${BLUE}" style="background-color:${BLUE};border-radius:999px;">
										<a href="${link(t)}" target="_blank" style="display:inline-block;padding:15px 34px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:999px;">${t.button}</a>
									</td>
								</tr>
							</table>`;
}

function fallback(t) {
	if (t.code) return '';
	return `
					<tr>
						<td style="padding:0 36px 28px 36px;font-family:${FONT};font-size:13px;line-height:20px;color:${MUTED};" class="pad">
							<div style="border-top:1px solid ${LINE};padding-top:20px;">
								Der Knopf funktioniert nicht? Kopiere diesen Link in deinen Browser:<br />
								<a href="${link(t)}" target="_blank" style="color:${BLUE};text-decoration:underline;word-break:break-all;">${link(t)}</a>
							</div>
						</td>
					</tr>`;
}

/** The committed files name nobody; apply.mjs fills in the address of the instance. */
function contact(supportEmail) {
	if (!supportEmail) return '';
	return `Fragen? Schreib an <a href="mailto:${supportEmail}" style="color:${BLUE};text-decoration:underline;">${supportEmail}</a>.<br />
								`;
}

export function render(t, { supportEmail = '' } = {}) {
	return `<!doctype html>
<html lang="de">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1" />
		<meta name="color-scheme" content="light" />
		<meta name="supported-color-schemes" content="light" />
		<title>${t.subject}</title>
		<style>
			@media only screen and (max-width: 520px) {
				.pad { padding-left: 24px !important; padding-right: 24px !important; }
				.title { font-size: 24px !important; line-height: 30px !important; }
			}
		</style>
	</head>
	<body style="margin:0;padding:0;background-color:${CANVAS};">
		<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${CANVAS};font-size:1px;line-height:1px;">${t.preheader}</div>
		<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${CANVAS};">
			<tr>
				<td align="center" style="padding:32px 16px 40px 16px;">
					<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
						<tr>
							<td align="center" style="padding:0 0 22px 0;">
								<a href="{{ .SiteURL }}" target="_blank" style="text-decoration:none;">
									<img src="${LOGO}" width="44" height="44" alt="" style="display:inline-block;vertical-align:middle;border:0;" />
									<span style="display:inline-block;vertical-align:middle;padding-left:8px;font-family:${FONT};font-size:22px;line-height:28px;font-weight:700;letter-spacing:-0.3px;color:${BLUE};">Offertio</span>
								</a>
							</td>
						</tr>
					</table>
					<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background-color:#ffffff;border:1px solid ${LINE};border-radius:20px;">
						<tr>
							<td align="center" class="pad" style="padding:40px 36px 14px 36px;">
								<h1 class="title" style="margin:0;font-family:${FONT};font-size:26px;line-height:32px;font-weight:700;letter-spacing:-0.4px;color:${INK};">${t.heading}</h1>
							</td>
						</tr>
						<tr>
							<td align="center" class="pad" style="padding:0 36px 28px 36px;font-family:${FONT};font-size:16px;line-height:25px;color:${INK};">${t.text}</td>
						</tr>
						<tr>
							<td align="center" class="pad" style="padding:0 36px 24px 36px;">
								${action(t)}
							</td>
						</tr>
						<tr>
							<td align="center" class="pad" style="padding:0 36px 30px 36px;font-family:${FONT};font-size:14px;line-height:21px;color:${MUTED};">${t.note}</td>
						</tr>${fallback(t)}
					</table>
					<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
						<tr>
							<td align="center" style="padding:22px 24px 0 24px;font-family:${FONT};font-size:13px;line-height:20px;color:${MUTED};">
								${t.ignore}
							</td>
						</tr>
						<tr>
							<td align="center" style="padding:14px 24px 0 24px;font-family:${FONT};font-size:13px;line-height:20px;color:${MUTED};">
								${contact(supportEmail)}Offertio · Offerten, Rechnungen und Zeiterfassung für Selbständige in der Schweiz
							</td>
						</tr>
					</table>
				</td>
			</tr>
		</table>
	</body>
</html>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	for (const [name, template] of Object.entries(TEMPLATES)) {
		writeFileSync(join(here, `${name}.html`), render(template));
	}
	writeFileSync(
		join(here, 'subjects.json'),
		`${JSON.stringify(Object.fromEntries(Object.entries(TEMPLATES).map(([k, t]) => [k, t.subject])), null, '\t')}\n`
	);
	console.log(`wrote ${Object.keys(TEMPLATES).length} templates`);
}
