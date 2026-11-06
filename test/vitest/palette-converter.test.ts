import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	def: undefined as any,
	editing: true,
	revalidated: [] as string[],
}));

vi.mock('../../src/svelte-app/stores/services', () => ({
	viewStateService: {
		getcurClickLevelName: () => 'Phonetic',
		getCurAttrDef: () => 'Phonetic',
		isEditing: () => mocks.editing,
		getcursorInTextField: () => false,
	},
	configProviderService: { getLevelDefinition: () => mocks.def },
	levelService: {},
	handleGlobalKeystrokesService: {
		revalidateEditArea: () => {
			mocks.revalidated.push((document.querySelector('textarea.artic-label-edit') as HTMLTextAreaElement | null)?.value ?? '');
		},
	},
}));

import { initPaletteConverter } from '../../src/svelte-app/utils/palette-converter';
import { setXsampa, initPaletteTracking, pickSymbol, pickLabel, paletteState } from '../../src/svelte-app/stores/palette.svelte';

let dispose: () => void;
let stopTracking: () => void;
let ta: HTMLTextAreaElement;

function mk(): HTMLTextAreaElement {
	const el = document.createElement('textarea');
	el.className = 'artic-label-edit';
	document.body.appendChild(el);
	el.focus();
	return el;
}

/** Browser-like typing at the caret: keydown, insert (replacing the selection), input. */
function type(el: HTMLTextAreaElement, s: string, composing = false): void {
	for (const ch of s) {
		el.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
		const start = el.selectionStart!;
		el.value = el.value.slice(0, start) + ch + el.value.slice(el.selectionEnd!);
		el.setSelectionRange(start + ch.length, start + ch.length);
		el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ch, isComposing: composing }));
	}
}

/** Browser-like Backspace: keydown, delete before the caret unless prevented, input. */
function backspace(el: HTMLTextAreaElement): void {
	const e = new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
	if (!el.dispatchEvent(e)) return;
	const at = el.selectionStart!;
	if (at === 0) return;
	el.value = el.value.slice(0, at - 1) + el.value.slice(at);
	el.setSelectionRange(at - 1, at - 1);
	el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
}

function key(el: Element, k: string, init: KeyboardEventInit = {}): KeyboardEvent {
	const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
	el.dispatchEvent(e);
	return e;
}

const blur = (el: Element) => el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));

beforeEach(() => {
	mocks.def = undefined;
	mocks.editing = true;
	mocks.revalidated = [];
	setXsampa(false);
	stopTracking = initPaletteTracking();
	dispose = initPaletteConverter();
	ta = mk();
});
afterEach(() => {
	dispose();
	stopTracking();
	document.body.innerHTML = '';
});

describe('praat conversion', () => {
	it('converts \\sh typed char by char', () => {
		type(ta, '\\sh');
		expect(ta.value).toBe('ʃ');
		expect(ta.selectionStart).toBe(1);
	});

	it('Backspace right after conversion restores raw sequence', () => {
		type(ta, '\\sh');
		const e = key(ta, 'Backspace');
		expect(e.defaultPrevented).toBe(true);
		expect(ta.value).toBe('\\sh');
	});

	it.each(['ctrlKey', 'altKey', 'metaKey'])('Backspace with %s does not restore', (mod) => {
		type(ta, '\\sh');
		const e = key(ta, 'Backspace', { [mod]: true });
		expect(e.defaultPrevented).toBe(false);
		expect(ta.value).toBe('ʃ');
	});

	it('Backspace after another key does not restore', () => {
		type(ta, '\\sh');
		key(ta, 'ArrowLeft');
		const e = key(ta, 'Backspace');
		expect(e.defaultPrevented).toBe(false);
		expect(ta.value).toBe('ʃ');
	});

	it('does not convert composing input', () => {
		type(ta, '\\sh', true);
		expect(ta.value).toBe('\\sh');
	});

	it('ignores non-label elements', () => {
		const other = document.createElement('textarea');
		document.body.appendChild(other);
		other.focus();
		type(other, '\\sh');
		expect(other.value).toBe('\\sh');
	});

	it('detached element mid-sequence does not throw', () => {
		type(ta, '\\s');
		ta.remove();
		const b = mk();
		expect(() => type(b, '\\sh')).not.toThrow();
		expect(b.value).toBe('ʃ');
		expect(() => key(b, 'Backspace')).not.toThrow();
	});

	it('restore is dropped once the converted editor is detached', () => {
		type(ta, '\\sh');
		ta.remove();
		mk(); // next editor opens
		document.body.appendChild(ta);
		const e = key(ta, 'Backspace');
		expect(e.defaultPrevented).toBe(false);
		expect(ta.value).toBe('ʃ');
	});

	it('dispatches input after converting, without re-triggering', () => {
		let n = 0;
		ta.addEventListener('input', () => n++);
		type(ta, '\\sh');
		expect(n).toBe(4);
		expect(ta.value).toBe('ʃ');
	});

	it('revalidates the editor after a conversion', () => {
		type(ta, '\\sh');
		expect(mocks.revalidated.at(-1)).toBe('ʃ');
	});

	it('palette label is not Praat-converted', () => {
		pickLabel('\\sh');
		expect(ta.value).toBe('\\sh');
	});

	it('palette symbol is not Praat-converted', () => {
		type(ta, '\\s');
		pickSymbol('h');
		expect(ta.value).toBe('\\sh');
	});
});

describe('x-sampa conversion', () => {
	beforeEach(() => setXsampa(true));

	it('off: S + Enter unchanged', () => {
		setXsampa(false);
		type(ta, 'S');
		key(ta, 'Enter');
		expect(ta.value).toBe('S');
	});

	it('on: S + Enter converts before later bubbling keydown handler', () => {
		type(ta, 'S');
		let seen = '';
		const h = (e: KeyboardEvent) => { if (e.key === 'Enter') seen = (e.target as HTMLTextAreaElement).value; };
		document.addEventListener('keydown', h);
		key(ta, 'Enter');
		document.removeEventListener('keydown', h);
		expect(seen).toBe('ʃ');
		expect(ta.value).toBe('ʃ');
	});

	it('Enter revalidates the converted value', () => {
		type(ta, 'S');
		mocks.revalidated = [];
		key(ta, 'Enter');
		expect(mocks.revalidated).toEqual(['ʃ']);
	});

	it('space converts the typed word before the caret', () => {
		type(ta, 'S T');
		expect(ta.value).toBe('ʃ T');
		key(ta, 'Enter');
		expect(ta.value).toBe('ʃ θ');
	});

	it('typed suffix converts as one code', () => {
		type(ta, 't_h');
		key(ta, 'Enter');
		expect(ta.value).toBe('tʰ');
	});

	it('Enter converts only the word at the caret, never the whole field', () => {
		ta.value = 'Mary T ';
		ta.setSelectionRange(7, 7);
		type(ta, 'S');
		key(ta, 'Enter');
		expect(ta.value).toBe('Mary T ʃ');
	});

	it('legal labels: X-SAMPA is skipped entirely', () => {
		mocks.def = { attributeDefinitions: [{ name: 'Phonetic', legalLabels: ['S', 'T'] }] };
		type(ta, 'S');
		key(ta, ' ');
		expect(ta.value).toBe('S');
		key(ta, 'Enter');
		expect(ta.value).toBe('S');
		blur(ta);
		expect(ta.value).toBe('S');
	});

	it('prosodic palette key + Enter is left alone', () => {
		pickSymbol('H*');
		key(ta, 'Enter');
		expect(ta.value).toBe('H*');
	});

	it('palette key after typed text is left alone', () => {
		type(ta, 'L+');
		pickSymbol('H*');
		key(ta, 'Enter');
		expect(ta.value).toBe('L+H*');
	});

	it('only the typed part after a palette symbol converts', () => {
		pickSymbol('T');
		type(ta, '_h');
		key(ta, 'Enter');
		expect(ta.value).toBe('Tʰ');
	});

	it('existing label opened for editing + Enter is untouched', () => {
		ta.value = 'Mary';
		ta.setSelectionRange(0, 4);
		key(ta, 'Enter');
		expect(ta.value).toBe('Mary');
		ta.setSelectionRange(4, 4);
		key(ta, 'Enter');
		expect(ta.value).toBe('Mary');
		blur(ta);
		expect(ta.value).toBe('Mary');
	});

	it('typing over a selected label converts the typed word', () => {
		ta.value = 'Mary';
		ta.setSelectionRange(0, 4);
		type(ta, 'S');
		key(ta, 'Enter');
		expect(ta.value).toBe('ʃ');
	});

	it('Space mid-word is untouched', () => {
		ta.value = 'a';
		ta.setSelectionRange(0, 0);
		type(ta, 'S');
		expect(ta.value).toBe('Sa');
		key(ta, ' ');
		expect(ta.value).toBe('Sa');
		key(ta, 'Enter');
		expect(ta.value).toBe('Sa');
	});

	it('caret moved away from the typed word: nothing converts', () => {
		type(ta, 'S');
		ta.setSelectionRange(0, 0);
		key(ta, 'Enter');
		expect(ta.value).toBe('S');
	});

	it('Backspace inside the typed word keeps it typed', () => {
		type(ta, 'Sx');
		backspace(ta);
		key(ta, 'Enter');
		expect(ta.value).toBe('ʃ');
	});

	it('numeric word is skipped', () => {
		type(ta, 'S 2024');
		expect(ta.value).toBe('ʃ 2024');
		key(ta, 'Enter');
		expect(ta.value).toBe('ʃ 2024');
		key(ta, ' ');
		expect(ta.value).toBe('ʃ 2024');
	});

	it('focusout converts the typed word', () => {
		type(ta, 'S');
		blur(ta);
		expect(ta.value).toBe('ʃ');
	});

	it('focusout leaves an untyped backslash sequence alone', () => {
		ta.value = 'a \\sh';
		ta.setSelectionRange(5, 5);
		blur(ta);
		expect(ta.value).toBe('a \\sh');
	});

	it('focusout during composition is untouched', () => {
		type(ta, 'S');
		ta.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
		blur(ta);
		expect(ta.value).toBe('S');
		ta.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
		blur(ta);
		expect(ta.value).toBe('ʃ');
	});

	it('composing keydown untouched', () => {
		type(ta, 'S');
		ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }));
		expect(ta.value).toBe('S');
	});

	it('typed word in a detached editor is dropped', () => {
		type(ta, 'S');
		ta.remove();
		mk(); // next editor opens
		document.body.appendChild(ta);
		ta.setSelectionRange(1, 1);
		key(ta, 'Enter');
		expect(ta.value).toBe('S');
	});
});

describe('stale active input', () => {
	it('detached active input is dropped and picks are no-ops', () => {
		expect(paletteState.activeInput).toBe(ta);
		ta.remove();
		expect(() => pickSymbol('ə')).not.toThrow();
		expect(paletteState.activeInput).toBeNull();
		expect(ta.value).toBe('');
	});
});

describe('dispose', () => {
	it('removes listeners', () => {
		dispose();
		type(ta, '\\sh');
		expect(ta.value).toBe('\\sh');
		dispose = initPaletteConverter();
	});
});
