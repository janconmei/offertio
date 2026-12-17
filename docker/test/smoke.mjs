// Walks through a fresh Docker installation the way its owner would: account, sign-in,
// first invoice, mail, and that nothing internal is reachable from outside. Run by CI:
//
//   node docker/test/smoke.mjs create <url> <password of anna> <password of berta>
//   node docker/test/smoke.mjs verify <url> <password of anna>     after backup and restore
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const [mode, url, passwordA, passwordB] = process.argv.slice(2);
const settings = Object.fromEntries(
	readFileSync('.env', 'utf8')
		.split('\n')
		.filter((line) => /^[A-Z_]+=/.test(line))
		.map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)])
);
const MAIL = 'http://127.0.0.1:8025/api/v1';
const STATE = 'smoke-state.json';
const cookieName = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;

const authHeaders = { apikey: settings.ANON_KEY, 'content-type': 'application/json' };
const auth = (path, body) =>
	fetch(`${url}/auth/v1${path}`, {
		method: 'POST',
		headers: authHeaders,
		body: JSON.stringify(body)
	});

/** Signs in with a password and speaks to the API with the cookies the browser would hold. */
async function signIn(email, password) {
	const response = await auth('/token?grant_type=password', { email, password });
	assert.equal(response.status, 200, `sign-in of ${email}`);
	const value = `base64-${Buffer.from(JSON.stringify(await response.json())).toString('base64url')}`;
	const parts = value.match(/.{1,3180}/g);
	const cookie = parts
		.map((part, i) => `${parts.length === 1 ? cookieName : `${cookieName}.${i}`}=${part}`)
		.join('; ');
	return async (method, path, body, headers = {}) => {
		const raw = body instanceof Uint8Array;
		const result = await fetch(`${url}/api/v1${path}`, {
			method,
			redirect: 'manual',
			headers: {
				cookie,
				origin: url,
				'x-requested-with': 'offertio',
				'content-type': raw ? 'application/octet-stream' : 'application/json',
				...headers
			},
			...(body ? { body: raw ? body : JSON.stringify(body) } : {})
		});
		const type = result.headers.get('content-type') ?? '';
		return {
			status: result.status,
			body: type.includes('json') ? await result.json() : new Uint8Array(await result.arrayBuffer())
		};
	};
}

async function expectStatus(promise, status, what) {
	const result = await promise;
	assert.equal(
		result.status,
		status,
		`${what}: ${result.body instanceof Uint8Array ? 'binary' : JSON.stringify(result.body)}`
	);
	console.log(`ok  ${what}`);
	return result.body;
}

async function mailTo(address) {
	for (let attempt = 0; attempt < 30; attempt += 1) {
		const list = await (await fetch(`${MAIL}/search?query=to:${address}`)).json();
		if (list.messages?.length)
			return (await fetch(`${MAIL}/message/${list.messages[0].ID}`)).json();
		await new Promise((resolve) => setTimeout(resolve, 500));
	}
	throw new Error(`no mail to ${address}`);
}

const isPdf = (bytes) => Buffer.from(bytes.slice(0, 5)).toString() === '%PDF-';

if (mode === 'create') {
	const anna = await signIn('anna@example.ch', passwordA);
	const me = await expectStatus(anna('GET', '/me'), 200, 'the first visit creates an organisation');
	assert.equal(me.role, 'owner');
	await expectStatus(
		anna('PATCH', '/organisation', {
			name: 'Muster Design',
			street: 'Musterstrasse 1',
			postalCode: '8000',
			city: 'Zürich',
			email: 'anna@example.ch',
			iban: 'CH93 0076 2011 6238 5295 7'
		}),
		200,
		'settings are saved'
	);
	const client = await expectStatus(
		anna('POST', '/clients', {
			type: 'company',
			name: 'Beispiel AG',
			postalCode: '3000',
			city: 'Bern'
		}),
		201,
		'a client'
	);
	const pipeline = await expectStatus(
		anna('POST', '/pipelines', { clientId: client.id, title: 'Website' }),
		201,
		'a pipeline'
	);
	const draft = await expectStatus(
		anna('POST', '/documents', {
			pipelineId: pipeline.id,
			type: 'invoice',
			lines: [{ name: 'Konzept', quantity: 2, unit: 'hour', unitPrice: 15000, vatRate: 8.1 }]
		}),
		201,
		'an invoice draft'
	);
	const id = draft.document.id;
	const invoice = await expectStatus(
		anna('POST', `/documents/${id}/finalize`, {}),
		200,
		'finalizing gives it a number'
	);
	assert.match(invoice.number, /^INV-\d{4}-001$/);
	assert.ok(isPdf(await expectStatus(anna('GET', `/documents/${id}/pdf`), 200, 'its PDF')));
	await expectStatus(
		anna('POST', `/documents/${id}/send`, { to: 'kunde@example.ch' }),
		201,
		'sending it'
	);
	const sent = await mailTo('kunde@example.ch');
	assert.equal(sent.Attachments[0].FileName, `${invoice.number}.pdf`);
	assert.equal(sent.ReplyTo[0].Address, 'anna@example.ch');
	console.log('ok  the customer gets the PDF');

	const expense = await expectStatus(
		anna('POST', '/expenses', {
			category: 'office',
			vendor: 'Papeterie',
			description: 'Papier',
			amount: 1250,
			date: '2026-01-15'
		}),
		201,
		'an expense'
	);
	const receipt = new Uint8Array(9 * 1024 * 1024).fill(32);
	receipt.set(Buffer.from('%PDF-1.4\n'));
	await expectStatus(
		anna('PUT', `/expenses/${expense.id}/receipt`, receipt),
		200,
		'a receipt of 9 MB'
	);

	const berta = await signIn('berta@example.ch', passwordB);
	assert.deepEqual(await expectStatus(berta('GET', '/clients'), 200, 'a second account'), []);
	await expectStatus(berta('GET', `/documents/${id}`), 404, 'sees nothing of the first');

	const link = await auth('/otp', { email: 'anna@example.ch', create_user: false });
	assert.equal(link.status, 200, await link.text());
	const mail = await mailTo('anna@example.ch');
	assert.equal(mail.Subject, 'Dein Anmeldelink für Offertio');
	assert.ok(mail.HTML.includes(`${url}/favicon-192.png`), 'own template');
	assert.ok(mail.HTML.includes(`${url}/auth/v1/verify`), 'link points at this installation');
	console.log('ok  the sign-in link arrives in our own words');

	// Closed: no page, no account through the side door.
	const page = await fetch(`${url}/auth/registrieren`, { redirect: 'manual' });
	assert.equal(page.status, 303);
	const signUp = await auth('/signup', { email: 'fremd@example.ch', password: 'egal-egal-egal' });
	assert.equal(signUp.status, 422);
	assert.equal((await signUp.json()).error_code, 'signup_disabled');
	console.log('ok  registration is closed');

	// Internal addresses stay internal, even with the most powerful key.
	const service = {
		apikey: settings.SERVICE_ROLE_KEY,
		authorization: `Bearer ${settings.SERVICE_ROLE_KEY}`,
		'accept-profile': 'v2'
	};
	for (const path of [
		'/auth/v1/admin/users',
		'/auth/v1//admin/users',
		'/auth/v1/%61dmin/users',
		'/rest/v1/clients',
		'/storage/v1/bucket'
	]) {
		const response = await fetch(`${url}${path}`, { headers: service, redirect: 'manual' });
		const text = await response.text();
		assert.ok(
			response.status >= 300 && !text.includes('anna@example.ch') && !text.includes('Beispiel AG'),
			`${path} answered ${response.status}`
		);
	}
	console.log('ok  admin, data and file services are not reachable from outside');
	const login = await (await fetch(`${url}/auth/login`)).text();
	assert.ok(!login.includes(settings.SERVICE_ROLE_KEY) && !login.includes(settings.JWT_SECRET));

	writeFileSync(STATE, JSON.stringify({ id, number: invoice.number, expense: expense.id }));
} else {
	const state = JSON.parse(readFileSync(STATE, 'utf8'));
	const anna = await signIn('anna@example.ch', passwordA);
	const found = await expectStatus(anna('GET', `/documents/${state.id}`), 200, 'the invoice');
	assert.equal(found.document.number, state.number);
	assert.ok(isPdf(await expectStatus(anna('GET', `/documents/${state.id}/pdf`), 200, 'its PDF')));
	const receipt = await expectStatus(
		anna('GET', `/expenses/${state.expense}/receipt`),
		200,
		'the receipt'
	);
	assert.equal(receipt.byteLength, 9 * 1024 * 1024);
	await expectStatus(
		anna('POST', '/clients', { type: 'company', name: 'Neu AG', postalCode: '1', city: 'X' }),
		201,
		'and writing still works'
	);
}
