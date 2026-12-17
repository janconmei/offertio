<script lang="ts">
	import type { DraftForm } from '$lib/documents/draft-form.svelte';
	import { validPaymentTerms } from '$lib/documents/draft-payload';
	import { date } from '$lib/format';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';

	let { form }: { form: DraftForm } = $props();
</script>

<div class="space-y-1.5">
	<Label for="issueDate">Datum</Label><Input
		id="issueDate"
		type="date"
		bind:value={form.issueDate}
		onchange={form.markDirty}
	/>
</div>
{#if form.document.type === 'offer'}
	<div class="space-y-1.5">
		<Label for="validUntil">Gültig bis</Label><Input
			id="validUntil"
			type="date"
			bind:value={form.validUntil}
			onchange={form.markDirty}
		/>
	</div>
{:else if form.document.type === 'invoice'}
	<div class="space-y-1.5">
		<Label for="terms-days">Zahlungsfrist (Tage)</Label><Input
			id="terms-days"
			inputmode="numeric"
			autocomplete="off"
			class="text-right tabular-nums"
			aria-invalid={validPaymentTerms(form.paymentTermsDays) ? undefined : true}
			aria-describedby="due-hint"
			bind:value={form.paymentTermsDays}
			onchange={form.markDirty}
		/>
		<p
			id="due-hint"
			class="text-xs {validPaymentTerms(form.paymentTermsDays)
				? 'text-muted-foreground'
				: 'text-destructive-ink'}"
		>
			{validPaymentTerms(form.paymentTermsDays)
				? `Fällig am ${date(form.document.dueDate)}`
				: 'Bitte ganze Tage von 0 bis 365 eingeben.'}
		</p>
	</div>
{:else if form.document.type === 'delivery_note'}
	<div class="space-y-1.5">
		<Label for="deliveryDate">Lieferdatum</Label><Input
			id="deliveryDate"
			type="date"
			bind:value={form.deliveryDate}
			onchange={form.markDirty}
		/>
	</div>
{/if}
{#if form.priced}
	<fieldset>
		<legend class="mb-2 text-sm font-medium">Rabatt auf das Total</legend>
		<div class="grid grid-cols-[5rem_1fr] gap-2">
			<div class="space-y-1.5">
				<Label for="discount" class="text-xs font-normal text-muted-foreground">Prozent</Label
				><Input
					id="discount"
					class="text-right tabular-nums"
					inputmode="decimal"
					autocomplete="off"
					bind:value={form.discountPct}
					oninput={form.markDirty}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="discountName" class="text-xs font-normal text-muted-foreground"
					>Bezeichnung</Label
				><Input
					id="discountName"
					bind:value={form.discountName}
					oninput={form.markDirty}
					placeholder="z. B. Treuerabatt"
				/>
			</div>
		</div>
	</fieldset>
{/if}
