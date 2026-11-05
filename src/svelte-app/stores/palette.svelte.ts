import { viewStateService, configProviderService } from './services';
import { insertAtCaret, replaceValue } from '../../core/util/text-insert';
import { safeGetItem, safeSetItem } from '../../core/util/safe-storage';

type TextEl = HTMLInputElement | HTMLTextAreaElement;

const KEY_OPEN = 'artic.palette.open';
const KEY_TAB = 'artic.palette.tab';
const KEY_XSAMPA = 'artic.palette.xsampa';
const PANEL_SELECTOR = '#artic-palette-panel';
const EDITOR_SELECTOR = 'textarea.artic-label-edit, .artic-largetextinputfield textarea, input.artic-hierarchy-label-input';

let open = $state(safeGetItem(KEY_OPEN) === 'true');
let tab = $state(safeGetItem(KEY_TAB) || 'ipa');
let xsampa = $state(safeGetItem(KEY_XSAMPA) === 'true');
let activeInput = $state.raw<TextEl | null>(null);

export const paletteState = {
	get open() { return open; },
	get tab() { return tab; },
	get xsampa() { return xsampa; },
	get activeInput() { return activeInput; },
};

export function togglePalette(): void {
	open = !open;
	safeSetItem(KEY_OPEN, String(open));
}

export function setTab(id: string): void {
	tab = id;
	safeSetItem(KEY_TAB, id);
}

export function setXsampa(on: boolean): void {
	xsampa = on;
	safeSetItem(KEY_XSAMPA, String(on));
}

export function isLabelEditor(el: Element | null): el is TextEl {
	return !!el && typeof el.matches === 'function' && el.matches(EDITOR_SELECTOR);
}

export function initPaletteTracking(): () => void {
	const onFocusIn = (e: FocusEvent) => {
		const t = e.target as Element | null;
		if (isLabelEditor(t)) activeInput = t;
	};
	const onFocusOut = (e: FocusEvent) => {
		const next = e.relatedTarget as Element | null;
		if (next && (isLabelEditor(next) || next.closest(PANEL_SELECTOR))) return;
		if (e.target === activeInput) activeInput = null;
	};
	document.addEventListener('focusin', onFocusIn);
	document.addEventListener('focusout', onFocusOut);
	return () => {
		document.removeEventListener('focusin', onFocusIn);
		document.removeEventListener('focusout', onFocusOut);
	};
}

export function legalLabels(): string[] | undefined {
	const level = viewStateService.getcurClickLevelName();
	if (!level) return undefined;
	const attr = viewStateService.getCurAttrDef(level);
	const defs = configProviderService.getLevelDefinition(level)?.attributeDefinitions;
	if (!Array.isArray(defs)) return undefined;
	const labels = defs.find((d: any) => d.name === attr)?.legalLabels;
	return Array.isArray(labels) && labels.length > 0 ? labels : undefined;
}

export function pickSymbol(symbol: string): void {
	if (activeInput) insertAtCaret(activeInput, symbol);
}

export function pickLabel(label: string): void {
	if (activeInput) replaceValue(activeInput, label);
}
