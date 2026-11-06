import { describe, it, expect } from 'vitest';
import { insertAtCaret, replaceValue } from '../../src/core/util/text-insert';

function mk(value: string, start: number, end: number = start): HTMLInputElement {
	const el = document.createElement('input');
	document.body.appendChild(el);
	el.value = value;
	el.setSelectionRange(start, end);
	return el;
}

describe('text-insert', () => {
	it('insertAtCaret inserts at caret', () => {
		const el = mk('ab', 1);
		insertAtCaret(el, 'ʃ');
		expect(el.value).toBe('aʃb');
		expect(el.selectionStart).toBe(2);
		expect(el.selectionEnd).toBe(2);
	});

	it('insertAtCaret replaces selection', () => {
		const el = mk('abcd', 1, 3);
		insertAtCaret(el, 'ʃ');
		expect(el.value).toBe('aʃd');
		expect(el.selectionStart).toBe(2);
	});

	it('replaceValue replaces all and puts caret at end', () => {
		const el = mk('abc', 1);
		replaceValue(el, 'xyz!');
		expect(el.value).toBe('xyz!');
		expect(el.selectionStart).toBe(4);
		expect(el.selectionEnd).toBe(4);
	});

	it('both dispatch input event', () => {
		const el = mk('ab', 1);
		let n = 0;
		document.body.addEventListener('input', () => n++);
		insertAtCaret(el, 'x');
		replaceValue(el, 'y');
		expect(n).toBe(2);
	});
});
