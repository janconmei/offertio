<script lang="ts">
	import type { Snippet } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import OffertioLogo from '$lib/components/layout/OffertioLogo.svelte';
	import { greetingFor } from '$lib/format';
	import {
		figureLine,
		figurePose,
		POKE_LINES,
		type AuthField,
		type AuthMode
	} from '$lib/auth/figure';
	import type { LegalLink } from '$lib/instance';
	import { CircleCheck, QrCode, Timer } from '@lucide/svelte';
	import PaperFigure from './PaperFigure.svelte';

	const legalLink = 'underline underline-offset-3 hover:text-foreground';

	/**
	 * The frame shared by the sign-in and registration pages: the form, and beside it a stage
	 * on which the sheet from the logo lives. It greets by the time of day, reads along, looks
	 * away from passwords and sends the link off as a paper plane.
	 */
	let {
		title,
		description,
		mode,
		sent = false,
		failed = false,
		sending = false,
		legalLinks,
		children,
		footer
	}: {
		title: string;
		description: string;
		mode: AuthMode;
		/** The link or confirmation mail is on its way. */
		sent?: boolean;
		/** An error is showing. */
		failed?: boolean;
		sending?: boolean;
		/** The operator's terms, privacy notice and imprint; what is missing is left out. */
		legalLinks: LegalLink[];
		children: Snippet;
		footer?: Snippet;
	} = $props();

	const terms = $derived(legalLinks.find((link) => link.kind === 'terms'));
	const furtherLinks = $derived(legalLinks.filter((link) => link.kind !== 'terms'));

	let field = $state<AuthField | null>(null);
	let email = $state('');
	let passwordLength = $state(0);
	// An error stops counting once the user is typing again.
	let dismissed = $state(false);
	$effect(() => {
		if (failed) dismissed = false;
	});

	const stage = $derived({
		mode,
		field,
		email,
		passwordLength,
		sending,
		sent,
		failed: failed && !dismissed,
		greeting: greetingFor()
	});
	const pose = $derived(figurePose(stage));

	let poke = $state(0);
	let pokeLine = $state<string | null>(null);
	let pokeTimer: ReturnType<typeof setTimeout>;
	function onpoke() {
		pokeLine = POKE_LINES[poke % POKE_LINES.length]!;
		poke += 1;
		clearTimeout(pokeTimer);
		pokeTimer = setTimeout(() => (pokeLine = null), 2600);
	}
	const line = $derived(
		pose === 'idle' || pose === 'watch' ? (pokeLine ?? figureLine(stage)) : figureLine(stage)
	);

	const fieldOf = (target: EventTarget | null): AuthField | null => {
		const id = target instanceof HTMLInputElement ? target.id : '';
		return id === 'email' || id === 'password' || id === 'confirm' ? id : null;
	};
	function onfocusin(event: FocusEvent) {
		field = fieldOf(event.target);
		read(event.target);
	}
	function onfocusout(event: FocusEvent) {
		if (fieldOf(event.target) === field) field = null;
	}
	function oninput(event: Event) {
		dismissed = true;
		read(event.target);
	}
	function read(target: EventTarget | null) {
		if (!(target instanceof HTMLInputElement)) return;
		if (target.id === 'email') email = target.value;
		if (target.id === 'password') passwordLength = target.value.length;
		gaze();
	}

	// Where the figure looks: at the end of the address while it is typed, else at the cursor.
	let figureEl = $state<HTMLElement>();
	let formEl = $state<HTMLElement>();
	let pointer: { x: number; y: number } | null = null;
	let look = $state({ x: 0, y: 0 });
	let frame = 0;
	function gaze() {
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(() => {
			if (!figureEl) return;
			const box = figureEl.getBoundingClientRect();
			const from = { x: box.left + box.width / 2, y: box.top + box.height * 0.42 };
			let to = pointer;
			const input = field === 'email' ? formEl?.querySelector<HTMLInputElement>('#email') : null;
			if (input) {
				const r = input.getBoundingClientRect();
				const typed = Math.min(r.width - 28, input.value.length * 7.4);
				to = { x: r.left + 14 + typed, y: r.top + r.height / 2 };
			}
			if (!to) {
				look = { x: 0, y: 0 };
				return;
			}
			const dx = to.x - from.x;
			const dy = to.y - from.y;
			const reach = Math.min(1, Math.hypot(dx, dy) / 260);
			const angle = Math.atan2(dy, dx);
			look = { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach };
		});
	}
	// The chips drift a little against the cursor, each at its own depth.
	let drift = $state({ x: 0, y: 0 });
	function onpointermove(event: PointerEvent) {
		if (event.pointerType === 'touch') return;
		pointer = { x: event.clientX, y: event.clientY };
		drift = {
			x: (event.clientX / window.innerWidth) * 2 - 1,
			y: (event.clientY / window.innerHeight) * 2 - 1
		};
		gaze();
	}
	$effect(() => {
		void field;
		gaze();
	});
</script>

<svelte:window {onpointermove} />
<!-- The cursor left the window: look straight ahead again. -->
<svelte:document onmouseleave={() => ((pointer = null), gaze())} />

<main class="page">
	<header class="brand"><OffertioLogo class="h-8 w-auto" /></header>

	<aside class="stage surface-card" data-pose={pose} style="--px: {drift.x}; --py: {drift.y}">
		<div class="dots" aria-hidden="true"></div>
		<!-- What waits inside, drifting past: sample values. -->
		<ul class="chips" aria-hidden="true">
			<li class="chip one">
				<span class="icon ok"><CircleCheck /></span>
				<span><b>Zahlung erfasst</b><small>CHF 2’480.00</small></span>
			</li>
			<li class="chip two">
				<span class="icon"><QrCode /></span>
				<span><b>Rechnung RE-2026-041</b><small>Mit QR-Zahlteil versendet</small></span>
			</li>
			<li class="chip three">
				<span class="icon"><Timer /></span>
				<span><b>Zeit erfasst</b><small>3 h 45 min · Website-Relaunch</small></span>
			</li>
		</ul>
		<div class="scene">
			<p class="bubble" aria-hidden="true">
				{#key line}<span class="line">{line}</span>{/key}
			</p>
			<button
				type="button"
				class="figure-button"
				bind:this={figureEl}
				onclick={onpoke}
				tabindex="-1"
				aria-hidden="true"
			>
				<PaperFigure {pose} {look} hop={poke} class="size-full" />
			</button>
			<div class="ground" aria-hidden="true"></div>
			{#if sent && !prefersReducedMotion.current}
				<svg class="plane" viewBox="0 0 48 48" aria-hidden="true">
					<path
						d="M4,22.5 44,5 31,43 22.5,28Z"
						fill="var(--figure-paper)"
						stroke="var(--figure-ink)"
						stroke-width="2.6"
						stroke-linejoin="round"
					/>
					<path d="M22.5,28 44,5" fill="none" stroke="var(--figure-ink)" stroke-width="2.6" />
				</svg>
			{/if}
		</div>
		<p class="claim" aria-hidden="true">Offerte, Rechnung, Mahnung. Ein Vorgang.</p>
	</aside>

	<section class="form">
		<div class="w-full max-w-sm">
			<h1 class="text-3xl font-semibold tracking-tight">{title}</h1>
			<p class="mt-2 text-muted-foreground">{description}</p>
			<div
				bind:this={formEl}
				class="mt-7 space-y-4"
				role="presentation"
				{onfocusin}
				{onfocusout}
				{oninput}
			>
				{@render children()}
			</div>
			{#if footer}
				<p class="mt-6 text-sm text-muted-foreground">{@render footer()}</p>
			{/if}
			<!--
				Shown on both pages: a first sign-in with Google from the login page also creates an
				account, so the operator's terms are accepted here as well.
			-->
			{#if legalLinks.length > 0}
				<p class="mt-8 text-xs leading-relaxed text-muted-foreground">
					{#if terms}
						{mode === 'register' ? 'Mit dem Erstellen des Kontos' : 'Mit der Anmeldung'} akzeptierst du
						die
						<a class={legalLink} href={terms.href} target="_blank" rel="noopener">{terms.label}</a>.
					{/if}
					{#each furtherLinks as link, index (link.kind)}
						{#if index > 0}<span class="mx-1" aria-hidden="true">·</span>{/if}<a
							class={legalLink}
							href={link.href}
							target="_blank"
							rel="noopener">{link.label}</a
						>
					{/each}
				</p>
			{/if}
		</div>
	</section>
</main>

<style>
	/* Phone: logo, a low stage, the form. Desktop: the form left, the stage as a tall panel. */
	.page {
		display: grid;
		grid-template-rows: auto auto 1fr;
		min-height: 100svh;
	}
	.brand {
		padding: 1.1rem 1.25rem 0.35rem;
	}
	.form {
		display: flex;
		justify-content: center;
		padding: 1.5rem 1.25rem 4rem;
	}

	.stage {
		--figure-ink: oklch(0.29 0.085 255);
		--figure-edge: oklch(0.29 0.085 255);
		--figure-paper: oklch(1 0 0);
		--figure-paper-back: oklch(0.9 0.035 250);
		--stage-ink: oklch(0.985 0.005 250);
		container-type: inline-size;
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: hidden;
		margin: 0.5rem 0.75rem 0;
		height: 9.5rem;
		border-radius: 1.5rem;
		color: var(--stage-ink);
		background:
			radial-gradient(90% 70% at 78% 8%, oklch(0.46 0.13 250 / 0.9), transparent 62%),
			radial-gradient(70% 60% at 10% 100%, oklch(0.36 0.12 285 / 0.75), transparent 60%),
			oklch(0.29 0.085 255);
	}
	:global(.dark) .stage {
		--figure-edge: oklch(0.2 0.03 255);
		border: 1px solid var(--border);
		background:
			radial-gradient(90% 70% at 78% 8%, oklch(0.36 0.1 250 / 0.8), transparent 62%),
			radial-gradient(70% 60% at 10% 100%, oklch(0.28 0.09 285 / 0.7), transparent 60%),
			oklch(0.215 0.03 255);
	}
	/* Glass brings its own wallpaper: the stage is one more material on top of it. */
	:global([data-theme='glass']) .stage {
		--figure-edge: oklch(0.17 0.02 260);
		background: rgb(var(--material-tint) / var(--material-opacity));
	}

	.dots {
		position: absolute;
		inset: 0;
		background-image: radial-gradient(circle, rgb(255 255 255 / 0.2) 1px, transparent 1.4px);
		background-size: 22px 22px;
		mask-image: radial-gradient(ellipse 65% 60% at 50% 55%, black 20%, transparent 75%);
	}

	.scene {
		position: relative;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		column-gap: 1.1rem;
		width: 100%;
		padding: 0 1.25rem 0 1.5rem;
	}
	.figure-button {
		grid-area: 1 / 1;
		width: 4.6rem;
		cursor: pointer;
		border-radius: 1rem;
		outline: none;
		filter: drop-shadow(0 10px 14px rgb(0 0 0 / 0.28));
		animation: arrive 0.7s cubic-bezier(0.2, 0.9, 0.25, 1.15) both;
	}
	.ground {
		grid-area: 2 / 1;
		justify-self: center;
		width: 3.6rem;
		height: 0.45rem;
		margin-top: 0.15rem;
		border-radius: 50%;
		background: rgb(0 0 0 / 0.3);
		filter: blur(5px);
	}
	.bubble {
		grid-area: 1 / 2;
		justify-self: start;
		position: relative;
		max-width: 15rem;
		padding: 0.65rem 0.95rem;
		border-radius: 1.1rem;
		background: var(--figure-paper);
		color: var(--figure-ink);
		font-size: 0.95rem;
		font-weight: 550;
		line-height: 1.35;
		text-wrap: balance;
		box-shadow: 0 10px 30px rgb(0 0 0 / 0.22);
		animation: pop 0.45s cubic-bezier(0.2, 0.9, 0.3, 1.3) 0.45s both;
	}
	/* The tail points at the figure: sideways on the phone, down on the desktop. */
	.bubble::after {
		content: '';
		position: absolute;
		top: 50%;
		left: -0.38rem;
		width: 0.9rem;
		height: 0.9rem;
		border-radius: 0.2rem;
		background: inherit;
		transform: translateY(-50%) rotate(45deg);
	}
	.line {
		position: relative;
		z-index: 1;
		display: inline-block;
		animation: say 0.34s cubic-bezier(0.2, 0.9, 0.3, 1.2);
	}
	.chips,
	.claim {
		display: none;
	}
	.plane {
		position: absolute;
		top: 30%;
		left: 3.5rem;
		width: 2.5rem;
		animation: fly 1.5s cubic-bezier(0.45, 0, 0.35, 1) 0.25s both;
	}

	@media (min-width: 64rem) {
		.page {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
			grid-template-rows: 1fr;
		}
		.brand {
			position: absolute;
			top: 2rem;
			left: 2.5rem;
			padding: 0;
		}
		.form {
			grid-area: 1 / 1;
			align-items: center;
			padding: 5rem 2.5rem;
		}
		.stage {
			grid-area: 1 / 2;
			height: auto;
			margin: 0.75rem;
			border-radius: 2rem;
		}
		.scene {
			grid-template-columns: auto;
			justify-items: center;
			row-gap: 2.25rem;
			width: auto;
			padding: 0 2rem;
			transform: translateY(-1rem);
		}
		.bubble {
			grid-area: 1 / 1;
			justify-self: center;
			max-width: 24rem;
			padding: 0.95rem 1.4rem;
			font-size: 1.2rem;
			border-radius: 1.4rem;
			text-align: center;
		}
		.bubble::after {
			top: auto;
			bottom: -0.42rem;
			left: 50%;
			transform: translateX(-50%) rotate(45deg);
		}
		.figure-button {
			grid-area: 2 / 1;
			width: clamp(11rem, 29vh, 17rem);
			filter: drop-shadow(0 16px 22px rgb(0 0 0 / 0.3));
		}
		.ground {
			grid-area: 3 / 1;
			width: clamp(9rem, 22vh, 13rem);
			height: 1.1rem;
			margin-top: -1.6rem;
			filter: blur(10px);
		}
		.claim {
			position: absolute;
			inset: auto 0 1.6rem;
			display: block;
			text-align: center;
			font-size: 0.875rem;
			color: color-mix(in oklch, var(--stage-ink) 62%, transparent);
		}
		.plane {
			top: 48%;
			left: 50%;
			width: 4.5rem;
		}
	}

	/* The chips need room beside the figure: only on a wide stage. */
	@container (min-width: 40rem) {
		.chips {
			display: block;
		}
	}
	.chip {
		--depth: 1;
		position: absolute;
		display: flex;
		align-items: center;
		gap: 0.65rem;
		padding: 0.6rem 0.9rem 0.6rem 0.6rem;
		border: 1px solid rgb(255 255 255 / 0.16);
		border-radius: 1rem;
		background: rgb(255 255 255 / 0.09);
		box-shadow:
			inset 0 1px 0 rgb(255 255 255 / 0.14),
			0 12px 28px rgb(0 0 0 / 0.18);
		backdrop-filter: blur(10px);
		font-size: 0.8rem;
		line-height: 1.3;
		white-space: nowrap;
		translate: calc(var(--px) * var(--depth) * -14px) calc(var(--py) * var(--depth) * -10px);
		transition: translate 0.6s cubic-bezier(0.2, 0.8, 0.2, 1);
		animation: float 7s ease-in-out 4 alternate;
	}
	.chip b {
		display: block;
		font-weight: 600;
	}
	.chip small {
		display: block;
		font-size: inherit;
		color: color-mix(in oklch, var(--stage-ink) 68%, transparent);
		font-variant-numeric: tabular-nums;
	}
	.icon {
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border-radius: 0.65rem;
		background: rgb(255 255 255 / 0.14);
	}
	.icon :global(svg) {
		width: 1rem;
		height: 1rem;
	}
	.icon.ok {
		background: oklch(0.72 0.14 160 / 0.28);
		color: oklch(0.9 0.12 160);
	}
	.chip.one {
		top: 13%;
		left: 8%;
		rotate: -4deg;
	}
	.chip.two {
		--depth: 1.7;
		top: 55%;
		right: 4%;
		rotate: 3deg;
		animation-duration: 9s;
		animation-delay: -3s;
	}
	.chip.three {
		--depth: 0.6;
		bottom: 15%;
		left: 7%;
		rotate: 2deg;
		animation-duration: 8s;
		animation-delay: -5s;
	}

	@keyframes float {
		from {
			transform: translateY(-5px);
		}
		to {
			transform: translateY(6px);
		}
	}
	@keyframes arrive {
		from {
			opacity: 0;
			transform: translateY(2.5rem) scale(0.9);
		}
	}
	@keyframes pop {
		from {
			opacity: 0;
			transform: scale(0.8);
		}
	}
	@keyframes say {
		from {
			opacity: 0;
			transform: translateY(5px) scale(0.97);
		}
	}
	@keyframes fly {
		0% {
			opacity: 0;
			transform: translate(-50%, -20%) rotate(8deg) scale(0.4);
		}
		15% {
			opacity: 1;
		}
		45% {
			transform: translate(60%, -150%) rotate(-12deg) scale(1);
		}
		100% {
			opacity: 1;
			transform: translate(520%, -620%) rotate(-24deg) scale(0.9);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.line,
		.chip,
		.bubble,
		.figure-button {
			animation: none;
		}
		.chip {
			transition: none;
		}
	}
</style>
