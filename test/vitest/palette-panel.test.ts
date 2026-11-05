import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/svelte';
import { flushSync, tick } from 'svelte';

const mocks = vi.hoisted(() => ({
	level: undefined as string | undefined,
	attr: 'Phonetic' as string | undefined,
	def: undefined as any,
	item: undefined as any,
	elem: null as HTMLElement | null,
	editing: false,
	opened: [] as any[],
}));

vi.mock('../../src/svelte-app/stores/services', () => ({
	viewStateService: {
		getcurClickLevelName: () => mocks.level,
		getCurAttrDef: () => mocks.attr,
		getcurClickItems: () => (mocks.item ? [mocks.item] : []),
		getcurClickLevelType: () => 'SEGMENT',
		setEditing: (v: boolean) => { mocks.editing = v; },
	},
	configProviderService: { getLevelDefinition: () => mocks.def },
	levelService: {
		getlasteditAreaElem: () => mocks.elem,
		deleteEditArea: () => { mocks.elem?.querySelector('textarea')?.remove(); mocks.editing = false; },
		// Stand-in for LevelService.openEditArea: new textarea with the stored label, all selected, focused
		openEditArea: (item: any, elem: HTMLElement, type: string) => {
			mocks.opened.push({ item, elem, type });
			const ta = document.createElement('textarea');
			ta.className = '_1 artic-label-edit';
			ta.value = item.labels[0].value;
			elem.prepend(ta);
			ta.setSelectionRange(0, ta.value.length);
			ta.focus();
		},
	},
}));

import { setLanguage } from '../../src/core/util/i18n';
import { invalidate } from '../../src/svelte-app/stores/app-state.svelte';
import { paletteState, togglePalette, setTab, setXsampa, initPaletteTracking } from '../../src/svelte-app/stores/palette.svelte';
import { palettes } from '../../src/palettes';
import PalettePanel from '../../src/svelte-app/components/PalettePanel.svelte';

let dispose: () => void;

function setOpen(v: boolean) {
	if (paletteState.open !== v) togglePalette();
	flushSync();
}

/** Clear any stale activeInput left by a previous test: focus an editor, then a non-editor. */
function resetActive() {
	const ta = document.createElement('textarea');
	ta.className = 'artic-label-edit';
	const other = document.createElement('input');
	document.body.append(ta, other);
	ta.focus();
	other.focus();
	ta.remove();
	other.remove();
}

function editor(value = ''): HTMLTextAreaElement {
	const ta = document.createElement('textarea');
	ta.className = 'artic-label-edit';
	ta.value = value;
	document.body.appendChild(ta);
	ta.focus();
	flushSync();
	return ta;
}

/** Browser-like click: focus moves to the button unless mousedown was default-prevented. */
function press(btn: HTMLElement): boolean {
	const notPrevented = btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
	if (notPrevented) btn.focus();
	btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
	btn.click();
	flushSync();
	return notPrevented;
}

const panel = () => document.getElementById('artic-palette-panel');
const keys = (c: ParentNode) => Array.from(c.querySelectorAll<HTMLButtonElement>('button.sb-palette-key'));
const key = (c: ParentNode, sym: string) => keys(c).find((b) => b.dataset.symbol === sym)!;
const tabs = (c: ParentNode) => Array.from(c.querySelectorAll<HTMLButtonElement>('[role=tab]'));
const labelBtns = (c: ParentNode) => Array.from(c.querySelectorAll<HTMLButtonElement>('button.sb-palette-label'));

beforeEach(() => {
	setLanguage('en', false);
	mocks.level = undefined;
	mocks.attr = 'Phonetic';
	mocks.def = undefined;
	mocks.item = undefined;
	mocks.elem = null;
	mocks.editing = false;
	mocks.opened = [];
	dispose = initPaletteTracking();
	resetActive();
	setTab('ipa');
	setXsampa(false);
	setOpen(true);
});
afterEach(() => {
	dispose();
	document.body.innerHTML = '';
});

describe('PalettePanel open/closed', () => {
	it('closed renders nothing', () => {
		setOpen(false);
		const { container } = render(PalettePanel);
		expect(container.innerHTML.trim().replace(/<!---->/g, '')).toBe('');
		expect(panel()).toBeNull();
	});

	it('open shows three tabs, IPA selected', () => {
		const { container } = render(PalettePanel);
		expect(panel()).not.toBeNull();
		expect(tabs(container).map((t) => t.textContent?.trim())).toEqual(['IPA', 'Extended IPA', 'Prosodic']);
		expect(tabs(container).map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
	});

	it('a stale persisted tab falls back to the first palette', () => {
		setTab('praat');
		const { container } = render(PalettePanel);
		expect(tabs(container)[0].getAttribute('aria-selected')).toBe('true');
		expect(key(container, 'ʃ')).toBeTruthy();
	});

	it('clicking a tab switches the palette', () => {
		const { container } = render(PalettePanel);
		press(tabs(container)[2]);
		expect(paletteState.tab).toBe('prosodic');
		expect(tabs(container)[2].getAttribute('aria-selected')).toBe('true');
		expect(key(container, 'ʃ')).toBeUndefined();
		expect(keys(container).length).toBeGreaterThan(0);
	});

	it('close button closes the panel', () => {
		const { container } = render(PalettePanel);
		press(container.querySelector<HTMLButtonElement>('.sb-palette-close')!);
		expect(paletteState.open).toBe(false);
		expect(panel()).toBeNull();
	});

	it('labels follow the language', () => {
		setLanguage('sv', false);
		const { container } = render(PalettePanel);
		expect(tabs(container).map((t) => t.textContent?.trim())).toEqual(['IPA', 'Utökad IPA', 'Prosodi']);
	});
});

describe('toggling while a label editor is open', () => {
	it('re-opens the editor at the new geometry, keeping text, selection and focus', async () => {
		render(PalettePanel);
		const level = document.createElement('div');
		document.body.appendChild(level);
		mocks.elem = level;
		mocks.item = { id: 1, labels: [{ name: 'Phonetic', value: 'old' }] };
		const ta = document.createElement('textarea');
		ta.className = '_1 artic-label-edit';
		level.prepend(ta);
		ta.focus();
		ta.value = 'typed';
		ta.setSelectionRange(2, 3);
		mocks.editing = true;

		togglePalette();
		await tick();
		await tick();

		expect(mocks.opened).toHaveLength(1);
		expect(mocks.opened[0].elem).toBe(level);
		const now = level.querySelector<HTMLTextAreaElement>('textarea.artic-label-edit')!;
		expect(now).not.toBe(ta);
		expect(level.querySelectorAll('textarea')).toHaveLength(1);
		expect(now.value).toBe('typed');
		expect([now.selectionStart, now.selectionEnd]).toEqual([2, 3]);
		expect(document.activeElement).toBe(now);
		expect(paletteState.activeInput).toBe(now);
		expect(mocks.editing).toBe(true);
	});

	it('does nothing when no editor is open', async () => {
		mocks.elem = document.createElement('div');
		mocks.item = { id: 1, labels: [{ name: 'Phonetic', value: 'x' }] };
		togglePalette();
		await tick();
		await tick();
		expect(mocks.opened).toEqual([]);
	});
});

describe('PalettePanel keys', () => {
	it('click inserts at the caret and the textarea keeps focus', () => {
		const { container } = render(PalettePanel);
		const ta = editor('ab');
		ta.setSelectionRange(1, 1);
		const notPrevented = press(key(container, 'ʃ'));
		expect(notPrevented).toBe(false);
		expect(ta.value).toBe('aʃb');
		expect(ta.selectionStart).toBe(2);
		expect(document.activeElement).toBe(ta);
		expect(paletteState.activeInput).toBe(ta);
	});

	it('replaces the selection', () => {
		const { container } = render(PalettePanel);
		const ta = editor('xabcx');
		ta.setSelectionRange(1, 4);
		press(key(container, 'ə'));
		expect(ta.value).toBe('xəx');
		expect(ta.selectionStart).toBe(2);
		expect(ta.selectionEnd).toBe(2);
	});

	it('mousedown is default-prevented on keys, tabs, switch and close', () => {
		const { container } = render(PalettePanel);
		const controls = [key(container, 'ʃ'), ...tabs(container),
			container.querySelector<HTMLButtonElement>('[role=switch]')!,
			container.querySelector<HTMLButtonElement>('.sb-palette-close')!];
		for (const b of controls) {
			const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
			b.dispatchEvent(ev);
			expect(ev.defaultPrevented, b.outerHTML.slice(0, 80)).toBe(true);
		}
	});

	it('mousedown on the panel background (scroll area, headings) is default-prevented too', () => {
		const { container } = render(PalettePanel);
		for (const el of [panel()!, container.querySelector('[role=tabpanel]')!, container.querySelector('h3')!]) {
			const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
			el.dispatchEvent(ev);
			expect(ev.defaultPrevented, el.tagName).toBe(true);
		}
	});

	it('combining keys show on a dotted circle and insert bare', () => {
		const { container } = render(PalettePanel);
		const comb = palettes[0].groups.flatMap((g) => g.keys ?? []).find((k) => k.combining)!;
		const btn = key(container, comb.symbol);
		expect(btn.textContent).toBe('◌' + comb.symbol);
		const ta = editor('a');
		ta.setSelectionRange(1, 1);
		press(btn);
		expect(ta.value).toBe('a' + comb.symbol);
	});

	it('title shows name and code point', () => {
		const { container } = render(PalettePanel);
		expect(key(container, 'ʃ').title).toBe('LATIN SMALL LETTER ESH (U+0283)');
	});

	it('no active input: keys disabled, clicking does nothing and does not throw', () => {
		const { container } = render(PalettePanel);
		expect(paletteState.activeInput).toBeNull();
		expect(keys(container).every((b) => b.disabled)).toBe(true);
		expect(tabs(container).every((b) => !b.disabled)).toBe(true);
		expect(() => press(key(container, 'ʃ'))).not.toThrow();
	});

	it('keys enable when an editor gains focus', () => {
		const { container } = render(PalettePanel);
		editor();
		expect(keys(container).every((b) => !b.disabled)).toBe(true);
	});

	it('ignores key clicks while an IME composition is active', () => {
		const { container } = render(PalettePanel);
		const ta = editor('a');
		ta.setSelectionRange(1, 1);
		ta.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
		press(key(container, 'ʃ'));
		expect(ta.value).toBe('a');
		ta.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
		press(key(container, 'ʃ'));
		expect(ta.value).toBe('aʃ');
	});

	it('X-SAMPA switch toggles and persists', () => {
		const { container } = render(PalettePanel);
		const sw = container.querySelector<HTMLButtonElement>('[role=switch]')!;
		expect(sw.getAttribute('aria-checked')).toBe('false');
		press(sw);
		expect(paletteState.xsampa).toBe(true);
		expect(sw.getAttribute('aria-checked')).toBe('true');
		expect(localStorage.getItem('artic.palette.xsampa')).toBe('true');
	});
});

describe('PalettePanel grid headers', () => {
	it('consonant and vowel grids have column and row headers', () => {
		const { container } = render(PalettePanel);
		const grids = Array.from(container.querySelectorAll('table.sb-palette-grid'));
		expect(grids.length).toBe(2);
		const [cons, vow] = grids;
		const colTexts = (t: Element) => Array.from(t.querySelectorAll('thead th')).map((th) => th.textContent?.trim());
		const rowTexts = (t: Element) => Array.from(t.querySelectorAll('tbody th')).map((th) => th.textContent?.trim());
		expect(colTexts(cons)).toHaveLength(11);
		expect(colTexts(cons)[0]).toBe('Bilabial');
		expect(colTexts(cons)[10]).toBe('Glottal');
		expect(rowTexts(cons)).toHaveLength(12);
		expect(rowTexts(cons)[0]).toBe('Plosive vl.');
		expect(colTexts(vow)).toHaveLength(6);
		expect(rowTexts(vow)).toHaveLength(7);
		expect(rowTexts(vow)[0]).toBe('Close');
		for (const th of Array.from(cons.querySelectorAll('thead th'))) expect(th.getAttribute('scope')).toBe('col');
		for (const th of Array.from(cons.querySelectorAll('tbody th'))) expect(th.getAttribute('scope')).toBe('row');
	});
});

describe('PalettePanel legal labels', () => {
	const withLabels = (attrDefs: any[], attr = 'Phonetic') => {
		mocks.level = 'Phonetic';
		mocks.attr = attr;
		mocks.def = { attributeDefinitions: attrDefs };
	};

	it('shows only label buttons: no tabs, no X-SAMPA switch, no keys', () => {
		withLabels([{ name: 'Phonetic', legalLabels: ['a', 'b', 'ʃ'] }]);
		const { container } = render(PalettePanel);
		expect(labelBtns(container).map((b) => b.textContent?.trim())).toEqual(['a', 'b', 'ʃ']);
		expect(tabs(container)).toEqual([]);
		expect(container.querySelector('[role=switch]')).toBeNull();
		expect(keys(container)).toEqual([]);
	});

	it('label click replaces the whole field, keeps focus, does not commit', () => {
		withLabels([{ name: 'Phonetic', legalLabels: ['a', 'b'] }]);
		const { container } = render(PalettePanel);
		const ta = editor('xyz');
		ta.setSelectionRange(1, 1);
		const enter = vi.fn();
		ta.addEventListener('keydown', enter);
		const notPrevented = press(labelBtns(container)[1]);
		expect(notPrevented).toBe(false);
		expect(ta.value).toBe('b');
		expect(document.activeElement).toBe(ta);
		expect(enter).not.toHaveBeenCalled();
	});

	it('label buttons are disabled without an active input', () => {
		withLabels([{ name: 'Phonetic', legalLabels: ['a', 'b'] }]);
		const { container } = render(PalettePanel);
		expect(labelBtns(container).every((b) => b.disabled)).toBe(true);
		expect(() => press(labelBtns(container)[0])).not.toThrow();
	});

	it('legalLabels: [] shows the standard keyboards', () => {
		withLabels([{ name: 'Phonetic', legalLabels: [] }]);
		const { container } = render(PalettePanel);
		expect(labelBtns(container)).toEqual([]);
		expect(tabs(container)).toHaveLength(3);
	});

	it('switching the attribute changes the legal set', () => {
		withLabels([{ name: 'A', legalLabels: ['x', 'y'] }, { name: 'B', legalLabels: ['p'] }, { name: 'C' }], 'A');
		const { container } = render(PalettePanel);
		expect(labelBtns(container).map((b) => b.textContent?.trim())).toEqual(['x', 'y']);
		mocks.attr = 'B';
		invalidate();
		flushSync();
		expect(labelBtns(container).map((b) => b.textContent?.trim())).toEqual(['p']);
		mocks.attr = 'C';
		invalidate();
		flushSync();
		expect(labelBtns(container)).toEqual([]);
		expect(tabs(container)).toHaveLength(3);
	});
});
