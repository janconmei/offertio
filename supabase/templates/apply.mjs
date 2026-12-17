/**
 * Writes the auth e-mail templates into the linked Supabase project. It changes only the
 * six subjects and six template bodies, nothing else of the auth configuration (unlike
 * `supabase config push`, which must never be run against this project).
 *
 *   node supabase/templates/apply.mjs            # asks for an access token, hidden
 *   node supabase/templates/apply.mjs --dry-run  # shows what would change, writes nothing
 *
 * The token comes from https://supabase.com/dashboard/account/tokens, or from the
 * environment variable SUPABASE_ACCESS_TOKEN. OFFERTIO_SUPPORT_EMAIL adds a contact line. The templates in place before the change are
 * saved under supabase/.temp/ (git-ignored), so they can be put back.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { TEMPLATES, render } from './build.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const API = process.env.SUPABASE_API_URL ?? 'https://api.supabase.com';
const dryRun = process.argv.includes('--dry-run');

/** The only keys this script ever sends. */
export function templateFields() {
	const supportEmail = process.env.OFFERTIO_SUPPORT_EMAIL ?? '';
	const fields = {};
	for (const [name, template] of Object.entries(TEMPLATES)) {
		fields[`mailer_subjects_${name}`] = template.subject;
		fields[`mailer_templates_${name}_content`] = render(template, { supportEmail });
	}
	return fields;
}

function askHidden(question) {
	return new Promise((resolve) => {
		const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
		// The question goes through readline, which redraws the line; only what is typed
		// afterwards is muted.
		rl.question(question, (answer) => {
			rl.close();
			process.stdout.write('\n');
			resolve(answer.trim());
		});
		rl._writeToOutput = () => {};
	});
}

/** Supabase says why it refused; that text names no secrets and tells what to fix. */
async function failure(step, response) {
	const text = await response.text().catch(() => '');
	let reason = text;
	try {
		reason = JSON.parse(text).message ?? text;
	} catch {
		// not JSON: show the text as it came
	}
	return `${step} fehlgeschlagen (HTTP ${response.status})${reason ? `: ${String(reason).slice(0, 400)}` : '.'}`;
}

async function main() {
	const ref =
		process.env.SUPABASE_PROJECT_REF ??
		readFileSync(join(here, '..', '.temp', 'project-ref'), 'utf8').trim();
	const token =
		process.env.SUPABASE_ACCESS_TOKEN ??
		(await askHidden(
			'Supabase Access Token einfügen und Enter drücken (Eingabe bleibt unsichtbar): '
		));
	if (!token) throw new Error('Kein Token angegeben.');
	const url = `${API}/v1/projects/${ref}/config/auth`;
	const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };

	const before = await fetch(url, { headers });
	if (!before.ok) throw new Error(await failure('Lesen', before));
	const current = await before.json();
	const wanted = templateFields();
	const changed = Object.keys(wanted).filter((key) => current[key] !== wanted[key]);

	console.log(`${changed.length} von ${Object.keys(wanted).length} Feldern unterscheiden sich:`);
	for (const key of changed) console.log(`  ${key}`);
	if (dryRun || changed.length === 0) {
		console.log(dryRun ? 'Probelauf: nichts geschrieben.' : 'Alles ist bereits aktuell.');
		return;
	}

	const backupDir = join(here, '..', '.temp');
	mkdirSync(backupDir, { recursive: true });
	const backup = join(backupDir, `auth-templates-backup-${Date.now()}.json`);
	writeFileSync(
		backup,
		JSON.stringify(
			Object.fromEntries(Object.keys(wanted).map((k) => [k, current[k] ?? null])),
			null,
			'\t'
		)
	);
	console.log(`Bisherige Vorlagen gesichert: ${backup}`);

	const body = Object.fromEntries(changed.map((key) => [key, wanted[key]]));
	const write = await fetch(url, { method: 'PATCH', headers, body: JSON.stringify(body) });
	if (!write.ok) throw new Error(await failure('Schreiben', write));

	const after = await (await fetch(url, { headers })).json();
	const wrong = Object.keys(wanted).filter((key) => after[key] !== wanted[key]);
	if (wrong.length > 0) throw new Error(`Nicht übernommen: ${wrong.join(', ')}`);
	console.log('Fertig: alle Vorlagen sind in Supabase aktiv.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	main().catch((error) => {
		console.error(error.message);
		process.exitCode = 1;
	});
}
