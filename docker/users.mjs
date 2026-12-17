// Accounts of a Docker installation, run by ./admin.sh inside the web container: the auth
// service takes these calls only with the service key and only from the Docker network.
import { randomBytes } from 'node:crypto';

const AUTH = process.env.AUTH_URL ?? 'http://auth:9999';
const [command, email] = process.argv.slice(2);

async function call(method, path, body) {
	const response = await fetch(`${AUTH}${path}`, {
		method,
		headers: {
			authorization: `Bearer ${process.env.SERVICE_ROLE_KEY}`,
			'content-type': 'application/json'
		},
		...(body ? { body: JSON.stringify(body) } : {})
	});
	const data = await response.json().catch(() => ({}));
	if (!response.ok) throw new Error(data.msg ?? data.message ?? `HTTP ${response.status}`);
	return data;
}

async function allUsers() {
	const users = [];
	for (let page = 1; ; page += 1) {
		const batch = (await call('GET', `/admin/users?page=${page}&per_page=100`)).users ?? [];
		users.push(...batch);
		if (batch.length < 100) return users;
	}
}

function needEmail() {
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? ''))
		throw new Error('Bitte eine E-Mail-Adresse angeben.');
	return email.toLowerCase();
}

const newPassword = () => randomBytes(12).toString('base64url');

async function main() {
	if (command === 'list-users') {
		for (const user of await allUsers())
			console.log(`${user.email}  (zuletzt angemeldet: ${user.last_sign_in_at ?? 'nie'})`);
		return;
	}
	const address = needEmail();
	const password = newPassword();
	if (command === 'add-user') {
		await call('POST', '/admin/users', { email: address, password, email_confirm: true });
		console.log(`Konto angelegt für ${address}`);
	} else {
		const user = (await allUsers()).find((u) => u.email === address);
		if (!user) throw new Error(`Kein Konto mit der Adresse ${address}.`);
		await call('PUT', `/admin/users/${user.id}`, { password });
		console.log(`Neues Passwort für ${address}`);
	}
	console.log(`Passwort: ${password}`);
}

main().catch((error) => {
	console.error(error.message);
	process.exitCode = 1;
});
