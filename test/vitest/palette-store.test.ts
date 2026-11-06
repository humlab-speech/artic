import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mocks = vi.hoisted(() => ({
	level: 'Phonetic' as string | undefined,
	attr: 'Phonetic' as string | undefined,
	def: { attributeDefinitions: [{ name: 'Phonetic', legalLabels: ['a', 'b'] }] } as any,
}));

vi.mock('../../src/svelte-app/stores/services', () => ({
	viewStateService: {
		getcurClickLevelName: () => mocks.level,
		getCurAttrDef: () => mocks.attr,
		getcurClickItems: () => [],
		isEditing: () => false,
	},
	configProviderService: { getLevelDefinition: () => mocks.def },
	levelService: { getlasteditAreaElem: () => null },
	handleGlobalKeystrokesService: { revalidateEditArea: () => {} },
}));

import {
	paletteState, togglePalette, setTab, setXsampa, isLabelEditor,
	initPaletteTracking, legalLabels, pickSymbol, pickLabel,
} from '../../src/svelte-app/stores/palette.svelte';

let dispose: () => void;
beforeEach(() => {
	document.body.innerHTML = '';
	mocks.level = 'Phonetic'; mocks.attr = 'Phonetic';
	mocks.def = { attributeDefinitions: [{ name: 'Phonetic', legalLabels: ['a', 'b'] }] };
	dispose = initPaletteTracking();
});
afterEach(() => { dispose(); });

function add(html: string) {
	document.body.insertAdjacentHTML('beforeend', html);
	return document.body.lastElementChild as HTMLElement;
}

describe('isLabelEditor', () => {
	it('matches editors only', () => {
		const a = add('<textarea class="artic-label-edit"></textarea>');
		const b = add('<div class="artic-largetextinputfield"><textarea></textarea></div>').querySelector('textarea')!;
		const c = add('<input class="artic-hierarchy-label-input">');
		const d = add('<input>');
		expect(isLabelEditor(a)).toBe(true);
		expect(isLabelEditor(b)).toBe(true);
		expect(isLabelEditor(c)).toBe(true);
		expect(isLabelEditor(d)).toBe(false);
		expect(isLabelEditor(null)).toBe(false);
	});
});

describe('active input tracking', () => {
	it('focusin on editor sets activeInput, unrelated does not', () => {
		const ta = add('<textarea class="artic-label-edit"></textarea>') as HTMLTextAreaElement;
		const other = add('<input>') as HTMLInputElement;
		ta.focus();
		expect(paletteState.activeInput).toBe(ta);
		other.focus();
		expect(paletteState.activeInput).not.toBe(other);
	});
	it('focusout to outside non-editor clears; into panel keeps', () => {
		const ta = add('<textarea class="artic-label-edit"></textarea>') as HTMLTextAreaElement;
		const panel = add('<div id="artic-palette-panel"><button>x</button></div>');
		const other = add('<input>') as HTMLInputElement;
		ta.focus();
		panel.querySelector('button')!.focus();
		expect(paletteState.activeInput).toBe(ta);
		ta.focus();
		other.focus();
		expect(paletteState.activeInput).toBeNull();
	});
	it('disposer stops tracking', () => {
		dispose();
		const ta = add('<textarea class="artic-label-edit"></textarea>') as HTMLTextAreaElement;
		ta.focus();
		expect(paletteState.activeInput).toBeNull();
		dispose = initPaletteTracking();
	});
});

describe('pick', () => {
	it('no-op without active input', () => {
		const ta = add('<textarea class="artic-label-edit"></textarea>') as HTMLTextAreaElement;
		ta.focus(); add('<input>').focus();
		expect(paletteState.activeInput).toBeNull();
		expect(() => pickSymbol('ə')).not.toThrow();
		expect(() => pickLabel('a')).not.toThrow();
	});
	it('inserts and replaces', () => {
		const ta = add('<textarea class="artic-label-edit"></textarea>') as HTMLTextAreaElement;
		ta.focus();
		pickSymbol('ə');
		expect(ta.value).toBe('ə');
		pickLabel('b');
		expect(ta.value).toBe('b');
	});
});

describe('legalLabels', () => {
	it('returns labels', () => { expect(legalLabels()).toEqual(['a', 'b']); });
	it('undefined cases', () => {
		mocks.def = { attributeDefinitions: [{ name: 'Phonetic', legalLabels: [] }] };
		expect(legalLabels()).toBeUndefined();
		mocks.def = { attributeDefinitions: [{ name: 'Phonetic' }] };
		expect(legalLabels()).toBeUndefined();
		mocks.def = { attributeDefinitions: [{ name: 'Other', legalLabels: ['x'] }] };
		expect(legalLabels()).toBeUndefined();
		mocks.def = undefined;
		expect(legalLabels()).toBeUndefined();
		mocks.def = {};
		expect(legalLabels()).toBeUndefined();
		mocks.level = undefined;
		expect(legalLabels()).toBeUndefined();
	});
});

describe('persistence', () => {
	it('toggle/tab/xsampa persist', () => {
		const before = paletteState.open;
		togglePalette();
		expect(paletteState.open).toBe(!before);
		expect(localStorage.getItem('artic.palette.open')).toBe(String(!before));
		setTab('praat');
		expect(paletteState.tab).toBe('praat');
		expect(localStorage.getItem('artic.palette.tab')).toBe('praat');
		setXsampa(true);
		expect(paletteState.xsampa).toBe(true);
		expect(localStorage.getItem('artic.palette.xsampa')).toBe('true');
	});
	it('loads persisted values on fresh module', async () => {
		localStorage.setItem('artic.palette.tab', 'ipa');
		localStorage.setItem('artic.palette.xsampa', 'true');
		localStorage.setItem('artic.palette.open', 'true');
		vi.resetModules();
		const m = await import('../../src/svelte-app/stores/palette.svelte');
		expect(m.paletteState.tab).toBe('ipa');
		expect(m.paletteState.xsampa).toBe(true);
		expect(m.paletteState.open).toBe(true);
	});
});
