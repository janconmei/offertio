/**
 * Only same-origin paths may be used as a post-login target; anything else goes
 * home. Parsed with the URL parser, because browsers strip tabs and newlines
 * ("/\t//evil.com" becomes "//evil.com") and accept backslashes as slashes.
 */
export function safeNext(candidate: string | null | undefined): string {
	if (!candidate) return '/';
	if (!/^\/[^/\\]/.test(candidate) && candidate !== '/') return '/';
	if (/[\u0000-\u001f\u007f]/.test(candidate)) return '/';
	try {
		const url = new URL(candidate, 'http://offertio.invalid');
		if (url.origin !== 'http://offertio.invalid') return '/';
		// "/..//host" normalises to the protocol-relative "//host": never hand that to Location.
		if (url.pathname.startsWith('//')) return '/';
		return `${url.pathname}${url.search}`;
	} catch {
		return '/';
	}
}
