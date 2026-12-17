<script lang="ts">
	import { cubicInOut } from 'svelte/easing';
	import { prefersReducedMotion, Tween } from 'svelte/motion';
	import type { FigurePose } from '$lib/auth/figure';

	/**
	 * The two sheets of the Offertio logo as a figure: it follows the cursor, reads along in the
	 * address field and turns its back on a password. White paper with ink, in every appearance.
	 */
	let {
		pose,
		look = { x: 0, y: 0 },
		hop = 0,
		class: className = ''
	}: {
		pose: FigurePose;
		/** Where it looks, each axis from -1 to 1. */
		look?: { x: number; y: number };
		/** Counts up to make the figure hop once. */
		hop?: number;
		class?: string;
	} = $props();

	// One sheet outline of the logo as a centre line: round top left and bottom right.
	const SHEET =
		'M27.52,9.83H95.36V102.71A9.36,9.36 0 0 1 86,112.07H18.17V19.18A9.36,9.36 0 0 1 27.52,9.83Z';
	const CENTRE_X = 56.76;

	// Turning its back: the front sheet flips over its upright axis, the face goes with it.
	const turn = new Tween(0, { duration: 440, easing: cubicInOut });
	$effect(() => {
		void turn.set(pose === 'away' ? 1 : 0, prefersReducedMotion.current ? { duration: 0 } : {});
	});
	const flip = $derived(Math.cos(turn.current * Math.PI));
	const facing = $derived(flip > 0);

	let blinking = $state(false);
	$effect(() => {
		if (prefersReducedMotion.current) return;
		let open: ReturnType<typeof setTimeout>;
		let next: ReturnType<typeof setTimeout>;
		const schedule = () => {
			next = setTimeout(
				() => {
					blinking = true;
					open = setTimeout(() => (blinking = false), 130);
					schedule();
				},
				2400 + Math.random() * 3600
			);
		};
		schedule();
		return () => {
			clearTimeout(next);
			clearTimeout(open);
		};
	});

	const eyes = $derived(pose === 'happy' ? 'arc' : 'dot');
	const mouth = $derived(
		pose === 'oops' ? 'wavy' : pose === 'wait' ? 'small' : pose === 'happy' ? 'wide' : 'smile'
	);
</script>

<svg
	xmlns="http://www.w3.org/2000/svg"
	viewBox="-6 -8 126 136"
	class="figure {className}"
	data-pose={pose}
	class:blinking
	style="--lx: {look.x}; --ly: {look.y}"
	aria-hidden="true"
>
	{#key hop}
		<g class="body" class:hop={hop > 0}>
			<g class="lean">
				<g class="back">
					<g class="wave">
						<path
							d={SHEET}
							transform="translate(24.29 -15.75) rotate(20.02)"
							fill="var(--figure-paper-back)"
							stroke="var(--figure-edge, var(--figure-ink))"
							stroke-width="4.67"
						/>
					</g>
				</g>
				<g transform="translate({CENTRE_X} 0) scale({flip} 1) translate({-CENTRE_X} 0)">
					<path
						d={SHEET}
						fill="var(--figure-paper)"
						stroke="var(--figure-edge, var(--figure-ink))"
						stroke-width="4.67"
					/>
					{#if facing}
						<g class="face" fill="var(--figure-ink)">
							<g class="eyes">
								{#if eyes === 'arc'}
									<path
										class="stroke"
										d="M32.6,55.2q5.4-7.4,10.8,0M68.3,56q5.4-7.4,10.8,0"
										stroke-width="3.6"
									/>
								{:else}
									<path
										class="eye"
										d="M38.12,48.26c7.42-1.68,7.22,11-1.01,8.29-4.54-1.49-2.28-7.55,1.01-8.29Z"
									/>
									<path
										class="eye"
										d="M73.74,49.09c7.76-1.78,6.4,11.3-1.02,8.3-3.55-1.44-2.47-7.49,1.02-8.3Z"
									/>
								{/if}
							</g>
							{#if mouth === 'wavy'}
								<path class="stroke" d="M47.5,69.5q4.6-4.4,9.2,0t9.2,0" stroke-width="3.4" />
							{:else if mouth === 'small'}
								<ellipse cx="57" cy="68.5" rx="3.6" ry="3.2" />
							{:else if mouth === 'wide'}
								<path
									d="M44.6,63.2c-.5-1.9,1.3-3.2,3.1-2.6,6.1,2,12.4,2,18.6.1,1.8-.6,3.6.8,3,2.7-1.6,6-6.2,10.4-12.4,10.4s-10.8-4.5-12.3-10.6Z"
								/>
							{:else}
								<path
									d="M52.22,64.02c.61.58.7,2.23,1.96,3.22,1.95,1.53,5.28.82,6.96-.82.57-.56.6-1.34,1.12-1.9,3.04-3.28,7.67,1.24,2.93,5.83-2.94,2.84-7.77,4.21-11.7,2.97-2.94-.92-6.94-4.95-5.95-8.18.58-1.9,3.52-2.25,4.69-1.12Z"
								/>
							{/if}
						</g>
					{:else}
						<!-- The back of the sheet: what shines through of a few printed lines. -->
						<g class="lines" stroke="var(--figure-ink)" stroke-width="3" stroke-linecap="round">
							<path d="M34,36H80M34,50H80M34,64H66" />
						</g>
					{/if}
				</g>
			</g>
		</g>
	{/key}
</svg>

<style>
	.figure {
		overflow: visible;
	}
	/* Only the layers moved by CSS; the flip carries its own centre in the attribute. */
	.body,
	.lean,
	.back,
	.face,
	.eyes,
	.eye {
		transform-box: fill-box;
		transform-origin: center;
	}
	.stroke {
		fill: none;
		stroke: var(--figure-ink);
		stroke-linecap: round;
	}
	.lines {
		opacity: 0.16;
	}

	/* Resting: a slow breath. Each layer follows the gaze a little, the face the most. */
	.body {
		animation: breathe 5s ease-in-out 8;
	}
	.lean {
		transform: rotate(calc(var(--lx) * 2.5deg));
		transition: transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	.back {
		transform: translate(calc(var(--lx) * -1.6px), calc(var(--ly) * -1px));
		transition: transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	.face {
		transform: translate(calc(var(--lx) * 9px), calc(var(--ly) * 7px));
		transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	.eyes {
		transform: translate(calc(var(--lx) * 2px), calc(var(--ly) * 1.5px));
		transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	.eye {
		transition: transform 0.09s ease-out;
	}
	.blinking .eye {
		transform: scaleY(0.12);
	}
	/* The second sheet is its hand: it waves on arriving and whenever it is clicked. */
	.wave {
		transform-box: fill-box;
		transform-origin: 35% 75%;
		animation: wave 1.15s ease-in-out 0.55s;
	}
	.hop .wave {
		animation-delay: 0.1s;
	}

	.body.hop {
		animation:
			hop 0.62s cubic-bezier(0.3, 0, 0.3, 1),
			breathe 5s ease-in-out 0.62s 8;
	}
	[data-pose='happy'] .body {
		animation:
			hop 0.62s cubic-bezier(0.3, 0, 0.3, 1) 2,
			breathe 5s ease-in-out 1.24s 8;
	}
	[data-pose='oops'] .body {
		animation:
			shake 0.5s ease-in-out,
			breathe 5s ease-in-out 0.5s 8;
	}
	[data-pose='wait'] .body {
		animation: sway 1.1s ease-in-out infinite;
	}
	[data-pose='away'] .lean {
		transform: rotate(-3deg);
	}

	@keyframes wave {
		0%,
		100% {
			rotate: 0deg;
		}
		22%,
		66% {
			rotate: 13deg;
		}
		44%,
		88% {
			rotate: -2deg;
		}
	}
	@keyframes breathe {
		0%,
		100% {
			transform: translateY(0);
		}
		50% {
			transform: translateY(-2.5px);
		}
	}
	@keyframes hop {
		0%,
		100% {
			transform: translateY(0) scale(1, 1);
		}
		18% {
			transform: translateY(3px) scale(1.05, 0.93);
		}
		52% {
			transform: translateY(-17px) scale(0.97, 1.04);
		}
		82% {
			transform: translateY(1.5px) scale(1.03, 0.97);
		}
	}
	@keyframes shake {
		0%,
		100% {
			transform: rotate(0);
		}
		20%,
		60% {
			transform: rotate(-6deg);
		}
		40%,
		80% {
			transform: rotate(6deg);
		}
	}
	@keyframes sway {
		0%,
		100% {
			transform: rotate(-2.5deg);
		}
		50% {
			transform: rotate(2.5deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.body,
		.body.hop,
		[data-pose] .body,
		.wave {
			animation: none;
		}
		.lean,
		.back,
		.face,
		.eyes {
			transition: none;
		}
	}
</style>
