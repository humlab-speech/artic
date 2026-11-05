import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { vi } from 'vitest';

vi.mock('../../src/svelte-app/stores/services', () => ({ viewStateService: {}, configProviderService: {} }));

import { initPaletteConverter } from '../../src/svelte-app/utils/palette-converter';
import { setXsampa } from '../../src/svelte-app/stores/palette.svelte';

let dispose: () => void;
let ta: HTMLTextAreaElement;

function mk(): HTMLTextAreaElement {
	const el = document.createElement('textarea');
	el.className = 'artic-label-edit';
	document.body.appendChild(el);
	el.focus();
	return el;
}

function type(el: HTMLTextAreaElement, s: string, composing = false): void {
	for (const ch of s) {
		el.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
		el.value = el.value.slice(0, el.selectionStart!) + ch + el.value.slice(el.selectionEnd!);
		const pos = el.value.length;
		el.setSelectionRange(pos, pos);
		el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ch, isComposing: composing }));
	}
}

function key(el: Element, k: string): KeyboardEvent {
	const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
	el.dispatchEvent(e);
	return e;
}

beforeEach(() => {
	setXsampa(false);
	dispose = initPaletteConverter();
	ta = mk();
});
afterEach(() => {
	dispose();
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

	it('dispatches input after converting, without re-triggering', () => {
		let n = 0;
		ta.addEventListener('input', () => n++);
		type(ta, '\\sh');
		expect(n).toBe(4);
		expect(ta.value).toBe('ʃ');
	});
});

describe('x-sampa conversion', () => {
	it('off: S + Enter unchanged', () => {
		type(ta, 'S');
		key(ta, 'Enter');
		expect(ta.value).toBe('S');
	});

	it('on: S + Enter converts before later bubbling keydown handler', () => {
		setXsampa(true);
		type(ta, 'S');
		let seen = '';
		const h = (e: KeyboardEvent) => { if (e.key === 'Enter') seen = (e.target as HTMLTextAreaElement).value; };
		document.addEventListener('keydown', h);
		key(ta, 'Enter');
		document.removeEventListener('keydown', h);
		expect(seen).toBe('ʃ');
		expect(ta.value).toBe('ʃ');
	});

	it('on: space converts only the word before caret', () => {
		setXsampa(true);
		ta.value = 'S ';
		ta.value = 'S T';
		ta.setSelectionRange(1, 1);
		key(ta, ' ');
		expect(ta.value).toBe('ʃ T');
		expect(ta.selectionStart).toBe(1);
	});

	it('on: Enter converts whole text but skips numeric tokens', () => {
		setXsampa(true);
		ta.value = 'S 2024 S';
		ta.setSelectionRange(8, 8);
		key(ta, 'Enter');
		expect(ta.value).toBe('ʃ 2024 ʃ');
	});

	it('on: numeric word before caret skipped on space', () => {
		setXsampa(true);
		ta.value = '2024';
		ta.setSelectionRange(4, 4);
		key(ta, ' ');
		expect(ta.value).toBe('2024');
	});

	it('on: focusout converts whole text and flushes praat', () => {
		setXsampa(true);
		ta.value = 'S \\sh';
		ta.setSelectionRange(5, 5);
		ta.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
		expect(ta.value).toBe('ʃ ʃ');
	});

	it('composing keydown untouched', () => {
		setXsampa(true);
		ta.value = 'S';
		ta.setSelectionRange(1, 1);
		ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }));
		expect(ta.value).toBe('S');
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
