import node from '@sveltejs/adapter-node';
import vercel from '@sveltejs/adapter-vercel';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/**
 * A plain Node server unless OFFERTIO_ADAPTER=vercel (vercel.json sets it). Node runtime on
 * Vercel: pdfkit reads its font metrics from disk and swissqrbill needs Node APIs. The
 * region belongs next to the Supabase project, so each query is a short hop.
 */
const adapter =
	process.env.OFFERTIO_ADAPTER === 'vercel'
		? vercel({
				runtime: 'nodejs22.x',
				regions: [process.env.OFFERTIO_VERCEL_REGION || 'dub1']
			})
		: node();

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		adapter,
		// Scripts only from this server: the session cookies are readable by scripts.
		csp: {
			directives: {
				'script-src': ['self'],
				'object-src': ['none'],
				'base-uri': ['self'],
				'form-action': ['self'],
				'frame-ancestors': ['none']
			}
		}
	}
};

export default config;
