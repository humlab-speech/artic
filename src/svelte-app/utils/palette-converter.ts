import { praatStep, praatFlush, xsampaWord } from '../../core/util/symbol-convert';
import { isLabelEditor, isPaletteEdit, legalLabels, paletteState, revalidateEditor } from '../stores/palette.svelte';

type TextEl = HTMLInputElement | HTMLTextAreaElement;

interface Conversion {
	el: TextEl;
	raw: string;
	rawCaret: number;
	converted: string;
	caret: number;
}

/**
 * Text the user typed into `el`: one contiguous run [start, end), valid while the field still
 * holds `value`. Only this run is converted at word end. Palette inserts, pasted text and labels
 * already in the field are never part of it, so they are never rewritten.
 */
interface Typed {
	el: TextEl;
	start: number;
	end: number;
	value: string;
}

let lastConversion: Conversion | null = null;
let typed: Typed | null = null;
let busy = false;
let composing = false;

const caretOf = (el: TextEl) => el.selectionStart ?? el.value.length;

/**
 * Write value + caret and fire `input` so framework handlers see it; own event is ignored via `busy`.
 * No keyup follows a conversion, so the label validation is re-run here.
 */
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
	revalidateEditor();
}

/** Forget state that belongs to an editor no longer in the document. */
function dropStale(): void {
	if (lastConversion && !lastConversion.el.isConnected) lastConversion = null;
	if (typed && !typed.el.isConnected) typed = null;
}

/** Follow the typed run through one input event; anything but typing or erasing it ends the run. */
function track(el: TextEl, e: InputEvent): void {
	const caret = caretOf(el);
	const t = typed && typed.el === el ? typed : null;
	if (e.inputType === 'insertText' && e.data && el.selectionEnd === caret) {
		const at = caret - e.data.length;
		const before = el.value.slice(0, at) + el.value.slice(caret);
		if (t && t.end === at && t.value === before) {
			t.end = caret;
			t.value = el.value;
		} else {
			typed = { el, start: at, end: caret, value: el.value };
		}
		return;
	}
	if (
		e.inputType === 'deleteContentBackward' && t && caret >= t.start && caret < t.end &&
		el.value === t.value.slice(0, caret) + t.value.slice(t.end)
	) {
		t.end = caret;
		t.value = el.value;
		return;
	}
	typed = null;
}

/**
 * Word end (Space, Enter, blur): flush a pending Praat sequence, then X-SAMPA convert the typed
 * part of the word ending at the caret. Nothing happens unless the caret ends the typed run;
 * X-SAMPA is skipped mid-word, for tokens without ASCII letters (numbers) and whenever the
 * attribute has legal labels (those are matched exactly).
 */
function flushAt(el: TextEl): void {
	let text = el.value;
	let caret = caretOf(el);
	if (el.selectionEnd !== caret) return;
	const t = typed;
	if (!t || t.el !== el || t.end !== caret || t.value !== text) return;
	let start = t.start;
	const f = praatFlush(text, caret);
	if (f && text.lastIndexOf('\\', caret - 1) >= start) {
		({ text, caret } = f);
		start = Math.min(start, caret);
	}
	const atWordEnd = caret === text.length || /\s/.test(text[caret]);
	if (paletteState.xsampa && atWordEnd && !legalLabels()) {
		const m = /\S+$/.exec(text.slice(0, caret));
		const from = m ? Math.max(m.index, start) : caret;
		const part = text.slice(from, caret);
		if (/[A-Za-z]/.test(part)) {
			const conv = xsampaWord(part);
			text = text.slice(0, from) + conv + text.slice(caret);
			caret = from + conv.length;
			start = caret; // converted output is not typed text: never converted twice
		}
	}
	if (text === el.value) return;
	apply(el, text, caret);
	typed = { el, start, end: caret, value: text };
}

export function initPaletteConverter(): () => void {
	const onInput = (e: Event) => {
		if (busy) return;
		const el = e.target as Element | null;
		if (!isLabelEditor(el)) return;
		dropStale();
		lastConversion = null;
		const ie = e as InputEvent;
		if (isPaletteEdit() || ie.isComposing) {
			typed = null;
			return;
		}
		track(el, ie);
		if (/^delete/.test(ie.inputType || '')) return;
		const raw = el.value;
		const rawCaret = caretOf(el);
		const r = praatStep(raw, rawCaret);
		if (!r || r.text === raw) return;
		apply(el, r.text, r.caret);
		if (typed && typed.el === el) typed = { el, start: Math.min(typed.start, r.caret), end: r.caret, value: r.text };
		lastConversion = { el, raw, rawCaret, converted: r.text, caret: r.caret };
	};

	const onKeyDown = (e: KeyboardEvent) => {
		dropStale();
		const el = e.target as Element | null;
		const last = lastConversion;
		lastConversion = null;
		if (e.isComposing || !isLabelEditor(el)) return;
		if (e.key === 'Backspace') {
			if (
				last && last.el === el && !e.ctrlKey && !e.altKey && !e.metaKey && el.value === last.converted &&
				el.selectionStart === last.caret && el.selectionEnd === last.caret
			) {
				e.preventDefault();
				apply(el, last.raw, last.rawCaret);
				typed = null;
			}
			return;
		}
		if (e.key === 'Enter' || e.key === ' ') flushAt(el);
	};

	const onFocusOut = (e: FocusEvent) => {
		dropStale();
		lastConversion = null;
		const el = e.target as Element | null;
		if (composing || !isLabelEditor(el) || !el.isConnected) return;
		flushAt(el);
	};

	// A composition can end without compositionend (editor removed): reset on a new editor too
	const onFocusIn = (e: FocusEvent) => {
		dropStale();
		if (isLabelEditor(e.target as Element | null)) composing = false;
	};
	const onCompositionStart = () => { composing = true; };
	const onCompositionEnd = () => { composing = false; };

	const listeners: Array<[string, EventListener]> = [
		['input', onInput],
		['keydown', onKeyDown as EventListener],
		['focusout', onFocusOut as EventListener],
		['focusin', onFocusIn as EventListener],
		['compositionstart', onCompositionStart],
		['compositionend', onCompositionEnd],
	];
	for (const [type, fn] of listeners) document.addEventListener(type, fn, true);
	return () => {
		for (const [type, fn] of listeners) document.removeEventListener(type, fn, true);
		lastConversion = null;
		typed = null;
		composing = false;
	};
}
