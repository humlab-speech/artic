import { describe, it, expect } from 'vitest';
import praatTable from '../../src/palettes/praat.json';
import xsampaTable from '../../src/palettes/xsampa.json';
import {
	praatStep,
	praatFlush,
	createPraatConverter,
	xsampaWord,
	convertXsampaText,
} from '../../src/core/util/symbol-convert';

/** Type `seq` char by char through `step`, applying conversions like the input handler will. */
function typeSeq(step: typeof praatStep, seq: string): { text: string; pending: boolean | null } {
	let text = '';
	let pending: boolean | null = null;
	for (const ch of seq) {
		text += ch;
		const r = step(text, text.length);
		pending = r ? r.pending : null;
		if (r && !r.pending) text = r.text;
	}
	return { text, pending };
}

describe('praatStep', () => {
	it.each([
		['\\sh', 'ʃ'],
		['\\ng', 'ŋ'],
		['\\ef', 'ɛ'],
		['\\|1', 'ǀ'],
	])('%s -> %s', (seq, out) => {
		expect(typeSeq(praatStep, seq).text).toBe(out);
	});

	it('lone backslash returns null', () => {
		expect(praatStep('\\', 1)).toBeNull();
	});

	it('unknown sequence is untouched', () => {
		expect(praatStep('\\zz', 3)).toBeNull();
		expect(typeSeq(praatStep, '\\zz').text).toBe('\\zz');
	});

	it('partial prefix is pending, no change', () => {
		expect(praatStep('\\s', 2)).toEqual({ text: '\\s', caret: 2, pending: true });
	});

	it('converts mid-text and reports caret', () => {
		expect(praatStep('ab \\sh', 6)).toEqual({ text: 'ab ʃ', caret: 4, pending: false });
		expect(praatStep('\\shcd', 3)).toEqual({ text: 'ʃcd', caret: 1, pending: false });
	});

	it('plain text returns null', () => {
		expect(praatStep('abc', 3)).toBeNull();
		expect(praatStep('', 0)).toBeNull();
	});

	it('space after backslash is not a sequence', () => {
		expect(praatStep('\\ s', 3)).toBeNull();
	});
});

describe('praat complete-and-prefix keys', () => {
	const conv = createPraatConverter({ '\\ab': 'X', '\\abc': 'Y' });

	it('pending while longer key possible, then flush converts', () => {
		const r = conv.step('\\ab', 3);
		expect(r).toEqual({ text: '\\ab', caret: 3, pending: true });
		expect(conv.flush('\\ab', 3)).toEqual({ text: 'X', caret: 1 });
	});

	it('extending completes the longer key', () => {
		expect(conv.step('\\abc', 4)).toEqual({ text: 'Y', caret: 1, pending: false });
	});

	it('non-extending char converts the shorter key and keeps the char', () => {
		expect(conv.step('\\abd', 4)).toEqual({ text: 'Xd', caret: 2, pending: false });
	});

	it('flush returns null when nothing complete', () => {
		expect(conv.flush('\\a', 2)).toBeNull();
		expect(conv.flush('abc', 3)).toBeNull();
	});
});

describe('praatFlush', () => {
	it('null for non-pending text', () => {
		expect(praatFlush('\\zz', 3)).toBeNull();
	});
});

describe('xsampa', () => {
	it.each([
		['S', 'ʃ'],
		['@', 'ə'],
		['r\\', 'ɹ'],
		['s`', 'ʂ'],
		['ab', 'ab'],
		['J\\_<', 'ʄ'],
		['%foUn@"tIS@n', 'ˌfoʊnəˈtɪʃən'],
	])('%s -> %s', (inp, out) => {
		expect(xsampaWord(inp)).toBe(out);
	});

	it('longest match wins', () => {
		expect(xsampaWord('G\\_<')).toBe('ʛ');
		expect(xsampaWord('r\\`')).toBe('ɻ');
		expect(xsampaWord('r\\i')).toBe('ɹi');
	});

	it.each([
		['t_h', 'tʰ'],
		['n_j', 'nʲ'],
		["t'", 'tʲ'],
		['k_w', 'kʷ'],
		['d_G', 'dˠ'],
		['t_?\\', 'tˤ'],
		['a_~', 'ã'],
		['a~', 'ã'],
		['n_0', 'n̥'],
		['n=', 'n̩'],
		['n_=', 'n̩'],
		['t_d', 't̪'],
		['e_A', 'e̘'],
		['e_q', 'e̙'],
		['i_^', 'i̯'],
		['p_}', 'p̚'],
		['e_r', 'e̝'],
		['e_o', 'e̞'],
		['a_k', 'a̰'],
		['a_t', 'a̤'],
		['s_v', 's̬'],
		['o_O', 'o̹'],
		['o_c', 'o̜'],
		['e_"', 'ë'],
		['u_+', 'u̟'],
		['i_-', 'i̠'],
		['e_x', 'e̽'],
		['t_a', 't̺'],
		['t_m', 't̻'],
		['t_N', 't̼'],
		['d_n', 'dⁿ'],
		['d_l', 'dˡ'],
		['l_e', 'l̴'],
		['a`', 'a˞'],
		['@`', 'ɚ'],
		['mI5k', 'mɪɫk'],
		['v\\', 'ʋ'],
		['I\\', 'ᵻ'],
		['U\\', 'ᵿ'],
		['a-\\b', 'a‿b'],
	])('diacritic/suffix %s -> %s', (inp, out) => {
		expect(xsampaWord(inp)).toBe(out);
	});

	it('retroflex and click keys still win over the bare diacritic', () => {
		expect(xsampaWord('d`')).toBe('ɖ');
		expect(xsampaWord('r\\`')).toBe('ɻ');
		expect(xsampaWord('=\\')).toBe('ǂ');
		expect(xsampaWord('|\\|\\')).toBe('ǁ');
	});

	it('no underscore suffix in the table leaves "_" behind', () => {
		for (const k of Object.keys(xsampaTable)) {
			if (k.startsWith('_')) expect(xsampaWord('t' + k), k).not.toContain('_');
		}
	});

	it('convertXsampaText per token, keeps whitespace', () => {
		expect(convertXsampaText('S N')).toBe('ʃ ŋ');
		expect(convertXsampaText('S  N\n@')).toBe('ʃ  ŋ\nə');
		expect(convertXsampaText('')).toBe('');
	});
});

describe('conversion data', () => {
	const valid = (s: string) => {
		if (typeof s !== 'string' || s.length === 0) return false;
		for (const ch of s) {
			const cp = ch.codePointAt(0)!;
			if (cp === 0xfffd || (cp >= 0xd800 && cp <= 0xdfff) || cp < 0x20) return false;
		}
		return true;
	};

	it('values are non-empty valid strings', () => {
		for (const t of [praatTable, xsampaTable]) {
			for (const [k, v] of Object.entries(t)) {
				expect(k.length, k).toBeGreaterThan(0);
				expect(valid(v as string), k).toBe(true);
			}
		}
	});

	it('praat keys start with backslash', () => {
		for (const k of Object.keys(praatTable)) expect(k.startsWith('\\'), k).toBe(true);
	});

	it('spot checks', () => {
		const p = praatTable as Record<string, string>;
		expect(p['\\sh']).toBe('ʃ');
		expect(p['\\ct']).toBe('ɔ');
		expect(p['\\:f']).toBe('ː');
		expect(p['\\-5']).toBe('˥');
		const x = xsampaTable as Record<string, string>;
		expect(x['E']).toBe('ɛ');
		expect(x['?']).toBe('ʔ');
	});

	it('complete keys that are strict prefixes of longer keys match the recorded list', () => {
		const ambiguous = (t: Record<string, string>) =>
			Object.keys(t)
				.filter((k) => Object.keys(t).some((o) => o !== k && o.startsWith(k)))
				.sort();
		// Recorded from generated data: Praat has none; X-SAMPA relies on greedy longest match.
		expect(ambiguous(praatTable)).toEqual([]);
		expect(ambiguous(xsampaTable)).toEqual(XSAMPA_AMBIGUOUS);
	});
});

const XSAMPA_AMBIGUOUS: string[] = [
	'!', '3', ':', '=', '?', '@', 'B', 'G', 'G\\', 'H', 'I', 'J', 'J\\', 'K', 'L', 'M', 'N', 'O', 'R', 'U', 'X',
	'_B', '_H', '_R', 'g', 'r\\', '|\\',
];
