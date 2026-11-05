type TextEl = HTMLInputElement | HTMLTextAreaElement;

function fire(el: TextEl): void {
	el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Insert text at the caret (replacing any selection); caret ends after the text. */
export function insertAtCaret(el: TextEl, text: string): void {
	const start = el.selectionStart ?? el.value.length;
	const end = el.selectionEnd ?? start;
	el.setRangeText(text, start, end, 'end');
	// Explicit caret: jsdom's 'end' mode miscomputes the position when the selection was collapsed
	const pos = start + text.length;
	el.setSelectionRange(pos, pos);
	fire(el);
}

/** Replace the whole value; caret ends after the text. */
export function replaceValue(el: TextEl, text: string): void {
	el.setRangeText(text, 0, el.value.length, 'end');
	el.setSelectionRange(text.length, text.length);
	fire(el);
}
