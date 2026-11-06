<script lang="ts">
	import { onMount } from 'svelte';
	import { palettes, type PaletteGroup, type PaletteKey } from '../../palettes';
	import {
		paletteState, togglePalette, setTab, setXsampa, legalLabels, pickSymbol, pickLabel, isLabelEditor,
	} from '../stores/palette.svelte';
	import { getTick } from '../stores/app-state.svelte';
	import { tr } from '../stores/i18n.svelte';
	import { viewStateService } from '../stores/services';
	import Button from './ui/Button.svelte';
	import { icons } from './ui/icons';

	const DOTTED_CIRCLE = '◌';

	// Service state is not reactive: re-read on every tick (level marked, attribute switched, edit area removed)
	let labels = $derived.by(() => { getTick(); return legalLabels(); });
	let attrName = $derived.by(() => {
		getTick();
		const level = viewStateService.getcurClickLevelName();
		return level ? viewStateService.getCurAttrDef(level) : undefined;
	});
	let active = $derived.by(() => { getTick(); return !!paletteState.activeInput?.isConnected; });
	// The persisted tab may name a palette that no longer exists
	let current = $derived(palettes.find((p) => p.id === paletteState.tab) ?? palettes[0]);

	// Inserting into a field mid-composition would corrupt the IME's pending text.
	// A composition can end without compositionend (editor removed): reset on a new editor too.
	let composing = false;
	$effect(() => {
		void paletteState.activeInput;
		void active;
		composing = false;
	});
	onMount(() => {
		const start = () => { composing = true; };
		const end = () => { composing = false; };
		const focus = (e: FocusEvent) => { if (isLabelEditor(e.target as Element | null)) composing = false; };
		document.addEventListener('compositionstart', start, true);
		document.addEventListener('compositionend', end, true);
		document.addEventListener('focusin', focus, true);
		return () => {
			document.removeEventListener('compositionstart', start, true);
			document.removeEventListener('compositionend', end, true);
			document.removeEventListener('focusin', focus, true);
		};
	});

	/** Panel controls must not take focus from the label editor (it may commit on blur). */
	const keepFocus = (e: MouseEvent) => e.preventDefault();

	const codePoints = (s: string) =>
		Array.from(s, (c) => 'U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')).join(' ');
	const face = (k: PaletteKey) => (k.combining ? DOTTED_CIRCLE + k.symbol : k.symbol);

	function insert(symbol: string) {
		if (!composing) pickSymbol(symbol);
	}
	function replace(label: string) {
		if (!composing) pickLabel(label);
	}
</script>

{#snippet key(k: PaletteKey)}
	<button
		type="button"
		class="sb-palette-key"
		data-symbol={k.symbol}
		title="{k.name} ({codePoints(k.symbol)})"
		disabled={!active}
		onmousedown={keepFocus}
		onclick={() => insert(k.symbol)}
	>{face(k)}</button>
{/snippet}

{#snippet grid(g: PaletteGroup)}
	<table class="sb-palette-grid">
		{#if g.colHeaders}
			<thead>
				<tr>
					{#if g.rowHeaders}<td></td>{/if}
					{#each g.colHeaders as h}<th scope="col"><span>{tr(h)}</span></th>{/each}
				</tr>
			</thead>
		{/if}
		<tbody>
			{#each g.rows ?? [] as row, r}
				<tr>
					{#if g.rowHeaders}<th scope="row">{tr(g.rowHeaders[r])}</th>{/if}
					{#each row as k}<td>{#if k}{@render key(k)}{/if}</td>{/each}
				</tr>
			{/each}
		</tbody>
	</table>
{/snippet}

{#if paletteState.open}
	<!-- Mouse clicks anywhere in the drawer (gaps, headings, scroll area) must not take focus either -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<aside id="artic-palette-panel" class="sb-palette" aria-label={tr('palette.title')} onmousedown={keepFocus}>
		<div class="sb-palette-head">
			<h2 class="sb-palette-title">{labels ? tr('palette.legalLabels') : tr('palette.title')}</h2>
			{#if !labels}
				<button
					type="button"
					role="switch"
					class="sb-palette-switch"
					aria-checked={paletteState.xsampa}
					title={tr('palette.xsampaHint')}
					onmousedown={keepFocus}
					onclick={() => setXsampa(!paletteState.xsampa)}
				>{tr('palette.xsampa')}</button>
			{/if}
			<Button
				class="sb-palette-close"
				size="sm"
				iconOnly
				icon={icons.xmark}
				label={tr('palette.close')}
				onmousedown={keepFocus}
				onclick={togglePalette}
			/>
		</div>

		{#if labels}
			{#if attrName}<p class="sb-palette-sub sb-data">{attrName}</p>{/if}
			<p class="sb-palette-hint" class:sb-palette-hint-off={active}>{tr('palette.noInput')}</p>
			<!-- tabindex: a scroll region must be reachable by keyboard while its buttons are disabled -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div class="sb-palette-body sb-palette-labels" role="group" aria-label={tr('palette.legalLabels')} tabindex="0">
				{#each labels as l}
					<button
						type="button"
						class="sb-palette-label"
						disabled={!active}
						onmousedown={keepFocus}
						onclick={() => replace(l)}
					>{l}</button>
				{/each}
			</div>
		{:else}
			<div class="sb-palette-tabs" role="tablist" aria-label={tr('palette.tabs')}>
				{#each palettes as p (p.id)}
					<button
						type="button"
						role="tab"
						id="artic-palette-tab-{p.id}"
						aria-selected={p.id === current.id}
						aria-controls="artic-palette-tabpanel"
						onmousedown={keepFocus}
						onclick={() => setTab(p.id)}
					>{tr(p.titleKey)}</button>
				{/each}
			</div>
			<p class="sb-palette-hint" class:sb-palette-hint-off={active}>{tr('palette.noInput')}</p>
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div class="sb-palette-body" role="tabpanel" id="artic-palette-tabpanel" aria-labelledby="artic-palette-tab-{current.id}" tabindex="0">
				{#each current.groups as g (g.id)}
					<section class="sb-palette-group">
						<h3>{tr(g.titleKey)}</h3>
						{#if g.rows}{@render grid(g)}{/if}
						{#if g.keys}
							<div class="sb-palette-keys">
								{#each g.keys as k}{@render key(k)}{/each}
							</div>
						{/if}
					</section>
				{/each}
			</div>
		{/if}
	</aside>
{/if}
