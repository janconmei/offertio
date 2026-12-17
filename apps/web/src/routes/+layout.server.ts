import { instanceView } from '$lib/server/instance';
import { instance } from '$lib/server/instance-env';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => ({
	user: locals.user,
	instance: instanceView(instance())
});
