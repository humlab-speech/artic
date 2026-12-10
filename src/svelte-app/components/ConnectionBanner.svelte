<script lang="ts">
	import { tr } from '../stores/i18n.svelte';
	import Button from './ui/Button.svelte';
	import Icon from './ui/Icon.svelte';
	import { icons } from './ui/icons';

	interface Props {
		/** 'reconnecting': retrying on its own; 'stopped': the server refused, the user retries */
		state: 'ok' | 'reconnecting' | 'stopped';
		onReconnect: () => void;
	}
	let { state, onReconnect }: Props = $props();
</script>

{#if state !== 'ok'}
<div class="artic-connectionBanner" class:artic-connectionBanner-stopped={state === 'stopped'} role="status" aria-live="polite">
	<Icon icon={icons.warning} />
	<span class="artic-connectionBanner-text">
		{state === 'stopped' ? tr('connection.stopped') : tr('connection.reconnecting')}
		{tr('connection.workKept')}
	</span>
	<Button id="artic-reconnect" size="sm" variant="outline" icon={icons.rotate} label={tr('connection.reconnectNow')} onclick={onReconnect} />
</div>
{/if}

<style>
	.artic-connectionBanner {
		display: flex;
		align-items: center;
		gap: var(--sb-space-2);
		padding: var(--sb-space-1) var(--sb-space-3);
		background: var(--sb-warning-tint);
		color: var(--sb-text);
		border-bottom: 1px solid var(--sb-border);
		font-size: var(--sb-size-sm);
	}
	.artic-connectionBanner-stopped {
		background: var(--sb-danger-tint);
	}
	.artic-connectionBanner-text {
		flex: 1;
	}
</style>
