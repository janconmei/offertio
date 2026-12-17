import { env } from '$env/dynamic/private';
import { readInstanceConfig, type InstanceConfig } from './instance';

let cached: InstanceConfig | null = null;

/** The settings of this deployment; read once, the environment does not change at runtime. */
export function instance(): InstanceConfig {
	cached ??= readInstanceConfig({
		...env,
		NODE_ENV: process.env['NODE_ENV'],
		VERCEL_ENV: process.env['VERCEL_ENV']
	});
	return cached;
}
