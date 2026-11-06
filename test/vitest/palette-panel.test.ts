import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/svelte';
import { flushSync, tick } from 'svelte';

const mocks = vi.hoisted(() => ({
	level: undefined as string | undefined,
	attr: 'Phonetic' as string | undefined,
	def: undefined as any,
	item: undefined as any, // curClickItems[0]
	items: {} as Record<number, any>, // level items by id
	lastArea: null as string | null, // LevelService.lasteditArea ('_' + id)
	elem: null as HTMLElement | null,
	editing: false,
	opened: [] as any[],
	revalidated: 0,
}));

vi.mock('../../src/svelte-app/stores/services', () => ({
	viewStateService: {
		getcurClickLevelName: () => mocks.level,
		getCurAttrDef: () => mocks.attr,
		getcurClickItems: () => (mocks.item ? [mocks.item] : []),
		getcurClickLevelType: () => 'SEGMENT',
		isEditing: () => mocks.editing,
		getcursorInTextField: () => false,
		setEditing: (v: boolean) => { mocks.editing = v; },
	},
	configProviderService: { getLevelDefinition: () => mocks.def },
	handleGlobalKeystrokesService: { revalidateEditArea: () => { mocks.revalidated++; } },
	levelService: {
		getlasteditArea: () => mocks.lastArea,
		getlastID: () => parseInt(mocks.lastArea!.substr(1)),
		getItemFromLevelById: (_name: string, id: number) => mocks.items[id] ?? null,
		getlasteditAreaElem: () => mocks.elem,
		deleteEditArea: () => { if (mocks.lastArea) document.querySelector('.' + mocks.lastArea)?.remove(); mocks.editing = false; },
		// Stand-in for LevelService.openEditArea: new textarea with the stored label, all selected, focused
		openEditArea: (item: any, elem: HTMLElement, type: string) => {
			mocks.opened.push({ item, elem, type });
			const ta = document.createElement('textarea');
			ta.id = '_' + item.id;
			ta.className = '_' + item.id + ' artic-label-edit';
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
	mocks.items = {};
	mocks.lastArea = null;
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
	/** An open editor for item `id` as LevelService leaves it: textarea `_id` in the level element. */
	function openEdit(id: number, value: string) {
		const level = document.createElement('div');
		document.body.appendChild(level);
		mocks.elem = level;
		mocks.items[id] = { id, labels: [{ name: 'Phonetic', value: 'old' + id }] };
		mocks.lastArea = '_' + id;
		mocks.editing = true;
		const ta = document.createElement('textarea');
		ta.id = '_' + id;
		ta.className = '_' + id + ' artic-label-edit';
		level.prepend(ta);
		ta.focus();
		ta.value = value;
		ta.setSelectionRange(2, 3);
		return { level, ta };
	}
	async function toggleAndSettle() {
		togglePalette();
		await tick();
		await tick();
	}

	it('re-opens the editor at the new geometry, keeping text, selection and focus', async () => {
		render(PalettePanel);
		const { level, ta } = openEdit(1, 'typed');
		mocks.item = mocks.items[1];

		await toggleAndSettle();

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

	it('uses the item being edited, not curClickItems (e.g. after inserting a segment)', async () => {
		render(PalettePanel);
		const { level } = openEdit(1, 'typed');
		mocks.items[2] = { id: 2, labels: [{ name: 'Phonetic', value: 'other' }] };
		mocks.item = mocks.items[2]; // stale click item

		await toggleAndSettle();

		expect(mocks.opened.map((o) => o.item.id)).toEqual([1]);
		const now = level.querySelector<HTMLTextAreaElement>('textarea.artic-label-edit')!;
		// The commit reads '.' + lasteditArea: the reopened editor must carry that class
		expect(document.querySelector('.' + mocks.lastArea)).toBe(now);
		expect(now.value).toBe('typed');
		expect(level.querySelectorAll('textarea')).toHaveLength(1);
	});

	it('textarea not the one being edited: no relayout, textarea untouched, no throw', async () => {
		render(PalettePanel);
		const { level, ta } = openEdit(1, 'typed');
		mocks.lastArea = '_2';
		mocks.items[2] = { id: 2, labels: [{ name: 'Phonetic', value: 'other' }] };
		mocks.item = mocks.items[2];

		await toggleAndSettle();

		expect(mocks.opened).toEqual([]);
		expect(level.querySelector('textarea')).toBe(ta);
		expect(ta.value).toBe('typed');
		expect(document.activeElement).toBe(ta);
	});

	it('no relayout when not editing, without a last edit area, or when the item is gone', async () => {
		render(PalettePanel);
		const { ta } = openEdit(1, 'typed');
		mocks.item = mocks.items[1];
		mocks.editing = false;
		await toggleAndSettle();
		mocks.editing = true;
		mocks.lastArea = null;
		await toggleAndSettle();
		mocks.lastArea = '_1';
		mocks.items = {};
		await toggleAndSettle();
		expect(mocks.opened).toEqual([]);
		expect(ta.isConnected).toBe(true);
		expect(ta.value).toBe('typed');
	});

	it('does nothing when no editor is open', async () => {
		mocks.elem = document.createElement('div');
		mocks.items[1] = { id: 1, labels: [{ name: 'Phonetic', value: 'x' }] };
		mocks.lastArea = '_1';
		mocks.editing = true;
		await toggleAndSettle();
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

	it('a composition left open (no compositionend) does not block keys for the next editor', () => {
		const { container } = render(PalettePanel);
		const a = editor('a');
		a.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
		const b = editor('b');
		b.setSelectionRange(1, 1);
		press(key(container, 'ʃ'));
		expect(b.value).toBe('bʃ');
	});

	it('composing resets when the active editor disconnects', () => {
		const { container } = render(PalettePanel);
		const a = editor('a');
		a.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
		a.remove();
		invalidate();
		flushSync();
		expect(keys(container).every((k) => k.disabled)).toBe(true);
		const b = editor('');
		press(key(container, 'ʃ'));
		expect(b.value).toBe('ʃ');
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

	it('label click while editing re-runs the label validation', () => {
		withLabels([{ name: 'Phonetic', legalLabels: ['a', 'b'] }]);
		const { container } = render(PalettePanel);
		const ta = editor('xyz');
		mocks.editing = true;
		mocks.revalidated = 0;
		press(labelBtns(container)[0]);
		expect(ta.value).toBe('a');
		expect(mocks.revalidated).toBe(1);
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
