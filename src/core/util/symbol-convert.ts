import praatTable from '../../palettes/praat.json';
import xsampaTable from '../../palettes/xsampa.json';

export interface PraatStepResult {
	text: string;
	caret: number;
	pending: boolean;
}

export interface PraatConverter {
	step(text: string, caret: number): PraatStepResult | null;
	flush(text: string, caret: number): { text: string; caret: number } | null;
}

type Table = Record<string, string>;

function splice(text: string, start: number, end: number, rep: string): { text: string; caret: number } {
	return { text: text.slice(0, start) + rep + text.slice(end), caret: start + rep.length };
}

/** Build a Praat backslash-sequence converter over a table (keys include the leading backslash). */
export function createPraatConverter(table: Table): PraatConverter {
	const keys = Object.keys(table);
	const hasLonger = (s: string) => keys.some((k) => k.length > s.length && k.startsWith(s));
	const isPrefix = (s: string) => keys.some((k) => k.startsWith(s));

	/** The candidate sequence ending at caret: from the last backslash, no whitespace allowed. */
	function candidate(text: string, caret: number): { start: number; seq: string } | null {
		const start = text.lastIndexOf('\\', caret - 1);
		if (start < 0 || start >= caret) return null;
		const seq = text.slice(start, caret);
		if (/\s/.test(seq)) return null;
		return { start, seq };
	}

	return {
		step(text, caret) {
			const c = candidate(text, caret);
			if (!c || c.seq.length < 2) return null;
			const { start, seq } = c;
			if (Object.prototype.hasOwnProperty.call(table, seq)) {
				if (hasLonger(seq)) return { text, caret, pending: true };
				return { ...splice(text, start, caret, table[seq]), pending: false };
			}
			if (isPrefix(seq)) return { text, caret, pending: true };
			// Typed char broke a pending complete key: convert the key, keep the char.
			const head = seq.slice(0, -1);
			if (head.length >= 2 && Object.prototype.hasOwnProperty.call(table, head)) {
				const last = seq.slice(-1);
				return { ...splice(text, start, caret, table[head] + last), caret: start + table[head].length + 1, pending: false };
			}
			return null;
		},
		flush(text, caret) {
			const c = candidate(text, caret);
			if (!c || !Object.prototype.hasOwnProperty.call(table, c.seq)) return null;
			return splice(text, c.start, caret, table[c.seq]);
		},
	};
}

const praat = createPraatConverter(praatTable as Table);

export const praatStep = praat.step;
export const praatFlush = praat.flush;

const xsampa = xsampaTable as Table;
const xsampaKeys = Object.keys(xsampa).sort((a, b) => b.length - a.length);
const xsampaMax = xsampaKeys.length ? xsampaKeys[0].length : 0;

/** Greedy longest-match X-SAMPA to IPA for one word; unmatched chars pass through. */
export function xsampaWord(word: string): string {
	let out = '';
	let i = 0;
	while (i < word.length) {
		let hit = false;
		for (let len = Math.min(xsampaMax, word.length - i); len >= 1; len--) {
			const k = word.slice(i, i + len);
			if (Object.prototype.hasOwnProperty.call(xsampa, k)) {
				out += xsampa[k];
				i += len;
				hit = true;
				break;
			}
		}
		if (!hit) out += word[i++];
	}
	return out;
}

/** Apply xsampaWord to every whitespace-delimited token, preserving whitespace. */
export function convertXsampaText(text: string): string {
	return text.replace(/\S+/g, xsampaWord);
}
