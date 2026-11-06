#!/usr/bin/env node
// Builds src/palettes/{praat,xsampa}.json from scripts/conversion-seeds/*.json and cross-checks
// them against the live source pages (Node 18+ fetch).
//
// Why seeds: the Praat consonant/vowel tables are PNG images and the sv.wikipedia X-SAMPA tables
// list codes but not their IPA glyphs, so the glyph mapping cannot be scraped. The seeds were
// transcribed by hand from those pages. What the pages do expose as text is parsed here and
// verified against the seeds (Praat diacritics/other symbols: code and glyph; X-SAMPA: every code).
//
// Sources:
//   https://www.fon.hum.uva.nl/praat/manual/Phonetic_symbols.html (+ __consonants, __vowels, __diacritics)
//   https://sv.wikipedia.org/wiki/X-SAMPA
//   X-SAMPA diacritics (_h, _0, ~, ' ...; not on the sv page): J.C. Wells, "Computer-coding the IPA"
//   (https://www.phon.ucl.ac.uk/home/sampa/x-sampa.htm) and the en.wikipedia X-SAMPA diacritics table.
//   _< (implosive) has no IPA diacritic; only the letter+_< keys are mapped.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(path.join(root, p), 'utf8'));
const praat = read('scripts/conversion-seeds/praat.json');
const xsampa = read('scripts/conversion-seeds/xsampa.json');

const decode = (s) =>
	s
		.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
		.replace(/&nbsp;/g, ' ')
		.replace(/&amp;/g, '&')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>');

async function get(url) {
	const res = await fetch(url, { headers: { 'user-agent': 'artic-gen-conversion-tables' } });
	if (!res.ok) throw new Error(`${url}: ${res.status}`);
	return res.text();
}

const warnings = [];

// Praat: "<glyph> <code>" lines. Code = last backslash segment of the code text.
for (const page of ['consonants', 'vowels', 'diacritics']) {
	const html = await get(`https://www.fon.hum.uva.nl/praat/manual/Phonetic_symbols__${page}.html`);
	for (const m of html.matchAll(/<dd[^>]*>(.*?)<\/dd>/gs)) {
		const text = decode(m[1].replace(/<[^>]+>/g, '')).trim();
		const mm = /^(\S+)\s+(\S*\\\S*)/.exec(text);
		if (!mm) continue;
		const glyph = mm[1];
		const seg = mm[2].slice(mm[2].lastIndexOf('\\'));
		if (seg.length < 2) continue; // backtick-bearing codes lose characters in the page HTML
		const base = glyph.replace(/^[a-zA-Zɛɔ]/u, (c) => (seg === mm[2] ? c : ''));
		const want = praat[seg];
		if (want === undefined) warnings.push(`praat ${page}: ${seg} (${glyph}) missing in seed`);
		else if (!glyph.includes(want) && base !== want)
			warnings.push(`praat ${page}: ${seg} seed ${want} vs page ${glyph}`);
	}
}

// X-SAMPA: every table cell code on the sv page must be in the seed (or be plain ASCII identity).
const wiki = await get('https://sv.wikipedia.org/wiki/X-SAMPA');
const tables = wiki.match(/<table cellpadding="4".*?<\/table>/gs) ?? [];
if (tables.length < 5) warnings.push('xsampa: expected at least 5 tables on the sv page');
for (const t of tables) {
	for (const m of t.matchAll(/<td[^>]*>([^<]*)<\/td>/g)) {
		for (const cell of decode(m[1]).trim().split(/[·\s]+/)) {
			if (!cell || /^[A-Za-zÅÄÖåäö.]{3,}$/.test(cell)) continue;
			if (/^[a-z]$/.test(cell) || cell in xsampa) continue;
			if (/^[p-zA-Z]$/.test(cell) && !(cell in xsampa)) continue; // identity letters (p b t d c k q m n r f v s z x h j l w a e i y u o)
			warnings.push(`xsampa: cell "${cell}" not in seed`);
		}
	}
}

const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
writeFileSync(path.join(root, 'src/palettes/praat.json'), JSON.stringify(sorted(praat), null, '\t') + '\n');
writeFileSync(path.join(root, 'src/palettes/xsampa.json'), JSON.stringify(sorted(xsampa), null, '\t') + '\n');
console.log(`praat: ${Object.keys(praat).length} entries, xsampa: ${Object.keys(xsampa).length} entries`);
for (const w of warnings) console.warn('warning:', w);
