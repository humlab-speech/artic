import { describe, it, expect } from 'vitest';
import { palettes } from '../../src/palettes';
import en from '../../src/i18n/en.json';
import sv from '../../src/i18n/sv.json';

function lookup(dict: any, key: string): unknown {
	return key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), dict);
}

function keysOf(g: any) {
	return [...(g.keys ?? []), ...(g.rows ?? []).flat().filter((k: any) => k !== null)];
}

describe('palettes', () => {
	it('are ordered IPA, Extended IPA, Prosodic', () => {
		expect(palettes.map((p) => p.id)).toEqual(['ipa', 'ext-ipa', 'prosodic']);
	});

	for (const p of palettes) {
		describe(p.id, () => {
			const all = p.groups.flatMap(keysOf);

			it('has groups with keys', () => {
				expect(p.groups.length).toBeGreaterThan(0);
				for (const g of p.groups) expect(keysOf(g).length).toBeGreaterThan(0);
			});

			it('grid rows have equal length', () => {
				for (const g of p.groups) {
					if (g.rows) expect(new Set(g.rows.map((r) => r.length)).size, g.id).toBe(1);
				}
			});

			it('every key has non-empty symbol and name', () => {
				for (const k of all) {
					expect(k.symbol.length).toBeGreaterThan(0);
					expect(k.name.trim().length).toBeGreaterThan(0);
				}
			});

			it('symbols are valid code points', () => {
				for (const k of all) {
					for (const ch of k.symbol) {
						const cp = ch.codePointAt(0)!;
						expect(cp).toBeGreaterThan(0x1f);
						expect(cp).toBeLessThanOrEqual(0x10ffff);
						expect(cp >= 0xd800 && cp <= 0xdfff).toBe(false);
						expect(cp).not.toBe(0xfffd);
					}
				}
			});

			it('symbols are unique within the palette', () => {
				const syms = all.map((k) => k.symbol);
				expect(syms.filter((s, i) => syms.indexOf(s) !== i)).toEqual([]);
			});

			it('titleKeys exist in en and sv', () => {
				const keys = [p.titleKey, ...p.groups.map((g) => g.titleKey)];
				for (const k of keys) {
					expect(typeof lookup(en, k), `en ${k}`).toBe('string');
					expect(typeof lookup(sv, k), `sv ${k}`).toBe('string');
				}
			});

			it('grid headers match the grid and exist in en and sv', () => {
				for (const g of p.groups) {
					if (g.colHeaders) {
						expect(g.rows, g.id).toBeDefined();
						expect(g.colHeaders.length, g.id).toBe(g.rows![0].length);
					}
					if (g.rowHeaders) {
						expect(g.rows, g.id).toBeDefined();
						expect(g.rowHeaders.length, g.id).toBe(g.rows!.length);
					}
					for (const k of [...(g.colHeaders ?? []), ...(g.rowHeaders ?? [])]) {
						expect(typeof lookup(en, k), `en ${k}`).toBe('string');
						expect(typeof lookup(sv, k), `sv ${k}`).toBe('string');
					}
				}
			});

			it('ipa grids have headers', () => {
				for (const g of p.groups) {
					if (p.id === 'ipa' && g.rows) {
						expect(g.colHeaders, g.id).toBeDefined();
						expect(g.rowHeaders, g.id).toBeDefined();
					}
				}
			});

			it('combining marks are flagged combining', () => {
				for (const k of all) {
					const isMark = /^\p{M}$/u.test(k.symbol);
					if (isMark) expect(k.combining, k.name).toBe(true);
					if (k.combining) expect(isMark, k.name).toBe(true);
				}
			});
		});
	}
});
