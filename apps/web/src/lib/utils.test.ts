import { describe, expect, it } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
	it('joins class names and drops falsy values', () => {
		expect(cn('a', false && 'b', undefined, 'c')).toBe('a c');
	});

	it('lets the last conflicting Tailwind utility win', () => {
		expect(cn('p-2', 'p-4')).toBe('p-4');
		expect(cn('text-foreground', 'text-muted-foreground')).toBe('text-muted-foreground');
	});
});
