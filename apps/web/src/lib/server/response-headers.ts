/**
 * Headers for everything the app answers. An instance holds one person's books, so no
 * search engine may list it and no other site learns its address from a link.
 */
export function protectResponse(response: Response): Response {
	const headers = new Headers(response.headers);
	headers.set('x-robots-tag', 'noindex, nofollow, noarchive');
	if (headers.get('content-type')?.startsWith('text/html')) {
		headers.set('x-content-type-options', 'nosniff');
		headers.set('x-frame-options', 'DENY');
		headers.set('referrer-policy', 'same-origin');
	}
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers
	});
}
