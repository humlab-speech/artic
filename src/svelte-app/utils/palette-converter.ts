import { praatStep, praatFlush, xsampaWord } from '../../core/util/symbol-convert';
import { isLabelEditor, paletteState } from '../stores/palette.svelte';

type TextEl = HTMLInputElement | HTMLTextAreaElement;

interface Conversion {
	el: TextEl;
	raw: string;
	rawCaret: number;
	converted: string;
	caret: number;
}

let lastConversion: Conversion | null = null;
let busy = false;

/** Write value + caret and fire `input` so framework handlers see it; own event is ignored via `busy`. */
function apply(el: TextEl, text: string, caret: number): void {
	if (el.value === text) return;
	busy = true;
	try {
		el.value = text;
		el.setSelectionRange(caret, caret);
		el.dispatchEvent(new Event('input', { bubbles: true }));
	} finally {
		busy = false;
	}
}

/** X-SAMPA convert a token; tokens with no ASCII letters (numbers, punctuation) are left alone. */
function convertToken(tok: string): string {
	return /[A-Za-z]/.test(tok) ? xsampaWord(tok) : tok;
}

function convertAll(text: string): string {
	return text.replace(/\S+/g, convertToken);
}

/** Flush pending Praat sequence at caret, then X-SAMPA (word before caret or whole text). */
function flushAt(el: TextEl, whole: boolean): void {
	let text = el.value;
	let caret = el.selectionStart ?? text.length;
	const f = praatFlush(text, caret);
	if (f) ({ text, caret } = f);
	if (paletteState.xsampa) {
		if (whole) {
			const next = convertAll(text);
			caret = Math.min(convertAll(text.slice(0, caret)).length, next.length);
			text = next;
		} else {
			const before = text.slice(0, caret);
			const m = /\S+$/.exec(before);
			if (m) {
				const conv = convertToken(m[0]);
				text = before.slice(0, m.index) + conv + text.slice(caret);
				caret = m.index + conv.length;
			}
		}
	}
	apply(el, text, caret);
}

export function initPaletteConverter(): () => void {
	const onInput = (e: Event) => {
		if (busy || (e as InputEvent).isComposing) return;
		const el = e.target as Element | null;
		if (!isLabelEditor(el)) return;
		lastConversion = null;
		if (/^delete/.test((e as InputEvent).inputType || '')) return;
		const raw = el.value;
		const rawCaret = el.selectionStart ?? raw.length;
		const r = praatStep(raw, rawCaret);
		if (!r || r.text === raw) return;
		apply(el, r.text, r.caret);
		lastConversion = { el, raw, rawCaret, converted: r.text, caret: r.caret };
	};

	const onKeyDown = (e: KeyboardEvent) => {
		const el = e.target as Element | null;
		const last = lastConversion;
		lastConversion = null;
		if (e.isComposing || !isLabelEditor(el)) return;
		if (e.key === 'Backspace') {
			if (
				last && last.el === el && el.isConnected && el.value === last.converted &&
				el.selectionStart === last.caret && el.selectionEnd === last.caret
			) {
				e.preventDefault();
				apply(el, last.raw, last.rawCaret);
			}
			return;
		}
		if (e.key === 'Enter') flushAt(el, true);
		else if (e.key === ' ') flushAt(el, false);
	};

	const onFocusOut = (e: FocusEvent) => {
		lastConversion = null;
		const el = e.target as Element | null;
		if (!isLabelEditor(el)) return;
		flushAt(el, true);
	};

	document.addEventListener('input', onInput, true);
	document.addEventListener('keydown', onKeyDown, true);
	document.addEventListener('focusout', onFocusOut, true);
	return () => {
		document.removeEventListener('input', onInput, true);
		document.removeEventListener('keydown', onKeyDown, true);
		document.removeEventListener('focusout', onFocusOut, true);
		lastConversion = null;
	};
}
