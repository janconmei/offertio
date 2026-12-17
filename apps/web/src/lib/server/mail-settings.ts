export type MailSettings =
	| { kind: 'resend'; apiKey: string; from: string }
	| {
			kind: 'smtp';
			host: string;
			port: number;
			user: string | undefined;
			password: string | undefined;
			from: string;
			allowPlaintext: boolean;
	  };

/** Which provider sends the documents: Resend when its key is set, otherwise SMTP. */
export function mailSettings(env: Record<string, string | undefined>): MailSettings | null {
	const from = env['MAIL_FROM']?.trim();
	if (env['RESEND_API_KEY'])
		return from ? { kind: 'resend', apiKey: env['RESEND_API_KEY'], from } : null;
	const host = env['SMTP_HOST']?.trim();
	if (!host) return null;
	if (!from) throw new Error('MAIL_FROM must be set together with SMTP_HOST');
	const port = Number(env['SMTP_PORT'] || 587);
	if (!Number.isInteger(port) || port < 1 || port > 65535)
		throw new Error(`SMTP_PORT must be a port number (got "${env['SMTP_PORT']}")`);
	return {
		kind: 'smtp',
		host,
		port,
		user: env['SMTP_USER'] || undefined,
		password: env['SMTP_PASSWORD'] || undefined,
		from,
		allowPlaintext: env['SMTP_PLAINTEXT'] === 'on'
	};
}
