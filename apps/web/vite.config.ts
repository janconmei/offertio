import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [tailwindcss(), sveltekit()],
	// pdfkit reads its font metrics from disk at runtime; bundling would break the paths.
	ssr: { external: ['pdfkit', 'swissqrbill', 'nodemailer'] },
	test: {
		include: ['src/**/*.test.ts'],
		environment: 'node'
	}
});
