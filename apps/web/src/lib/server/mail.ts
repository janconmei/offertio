import { env } from '$env/dynamic/private';
import { createConsoleMailer, createResendMailer, type Mailer } from '@offertio/adapter-resend';
import { createSmtpMailer } from '@offertio/adapter-smtp';
import { devInMemoryEnabled } from './dev-mode';
import { mailSettings } from './mail-settings';

let cached: Mailer | null | undefined;

/**
 * The mail provider for this deployment: Resend or SMTP when configured, the console in
 * in-memory dev mode, otherwise null (the core then refuses to send with a clear
 * message instead of failing late).
 */
export function webMailer(): Mailer | null {
	if (cached !== undefined) return cached;
	const settings = mailSettings(env);
	if (settings?.kind === 'resend') cached = createResendMailer(settings);
	else if (settings?.kind === 'smtp') cached = createSmtpMailer(settings);
	else cached = devInMemoryEnabled() ? createConsoleMailer() : null;
	return cached;
}
