# Symbol Palette Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Right-hand slide-out panel of virtual symbol keyboards (IPA, Extended IPA, Prosodic) or a legal-label picker, inserting into the active label input without stealing focus, plus Praat and X-SAMPA auto-conversion to IPA.

**Architecture:** Pure TS utilities (caret insertion, conversion state machines) in `src/core/util/`, JSON data in `src/palettes/`, one store (`palette.svelte.ts`) tracking the active input and panel state, one generic `PalettePanel.svelte`. Converters are delegated document listeners, so `LevelService.createEditAreaElement` and key handling are untouched.

**Tech Stack:** Svelte 5, TypeScript, Vitest (jsdom), `safe-storage`, theme tokens (`--sb-*`).

**Spec:** `docs/superpowers/specs/2026-11-05-symbol-palette-panel-design.md`

## Global Constraints

- No new dependencies.
- Colour literals, `font-family` literals and px font sizes only under `src/core/theme/`; `npm run lint:tokens` must pass.
- Icons only from `src/svelte-app/components/ui/icons.ts`.
- `src/i18n/en.json` and `src/i18n/sv.json` keep key parity (tested). Symbol names stay English.
- Do not change `isEditing` / `cursorInTextField` semantics or existing key handling.
- Palette keys swallow `mousedown` (`preventDefault`) so the input never loses focus.
- Legal-label click fills the field only; Enter commits (spec, agreed).
- X-SAMPA toggle: global, off by default, persisted. Praat shortcuts always on.
- Drawer pushes layout (agreed).

## Review Focus

1. IME composition (`isComposing`) in progress: converters must not fire.
2. Edit textarea destroyed while a Praat sequence is pending: no throw, no stale state.
3. Selection (not just caret) when clicking a key: selection replaced, caret after symbol.
4. `legalLabels: []` (empty): treated as undefined, standard keyboards shown.
5. Level with several attributes: legal set follows the current attribute (`getCurAttrDef`), switches when it changes.
6. Praat `\` typed alone or an unknown sequence (`\zz`): left as typed, no data loss.
7. Panel open with no active input: keys disabled, clicking does nothing and nothing throws.

---

### Task 1: Caret insertion utility

**Files:**
- Create: `src/core/util/text-insert.ts`
- Test: `test/vitest/text-insert.test.ts`

**Interfaces:**
- Produces: `insertAtCaret(el: HTMLInputElement | HTMLTextAreaElement, text: string): void` and `replaceValue(el: HTMLInputElement | HTMLTextAreaElement, text: string): void`. Both set the value, place the caret after the inserted text, and dispatch a bubbling `input` event (so Svelte `oninput` handlers such as `LargeTextFieldInput` update).

- [ ] **Step 1: Write failing tests** `insertAtCaret inserts at caret`, `insertAtCaret replaces selection`, `replaceValue replaces all and puts caret at end`, `both dispatch input event`. E.g. value `'ab'`, caret 1, insert `'ʃ'` -> `'aʃb'`, `selectionStart === 2`.
- [ ] **Step 2: Run** `npx vitest run test/vitest/text-insert.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** using `setRangeText(text, start, end, 'end')`, then dispatch `new Event('input', { bubbles: true })`.
- [ ] **Step 4: Run** same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: caret insertion utility for palette`.

### Task 2: Conversion tables and engines

**Files:**
- Create: `scripts/gen-conversion-tables.mjs`, `src/palettes/praat.json`, `src/palettes/xsampa.json`, `src/core/util/symbol-convert.ts`
- Modify: `docs/THIRD-PARTY-NOTICES.md` (credit Praat manual and X-SAMPA sources)
- Test: `test/vitest/symbol-convert.test.ts`

**Interfaces:**
- Data: `praat.json` / `xsampa.json` are `Record<string, string>` (source sequence -> IPA; Praat keys include the leading backslash).
- Produces:
  - `praatStep(text: string, caret: number): { text: string; caret: number; pending: boolean } | null` — examines the text before `caret`. Returns a conversion when a Praat sequence ending at `caret - 1` is complete and the typed char at `caret - 1` cannot extend it; `pending` true when a longer sequence is still possible (no conversion yet). Returns `null` for no match.
  - `praatFlush(text: string, caret: number): { text: string; caret: number } | null` — converts a pending complete sequence before `caret` (used on space/Enter/blur).
  - `xsampaWord(word: string): string` — greedy longest-match conversion of one whole word.
  - `convertXsampaText(text: string): string` — applies `xsampaWord` to each whitespace-delimited token.

- [ ] **Step 1: Write generator** `scripts/gen-conversion-tables.mjs`: fetches the Praat phonetic-symbols page and the X-SAMPA Wikipedia (sv) table, parses to the two JSON files, commits output. Run once: `node scripts/gen-conversion-tables.mjs`. Spot-check by hand against the pages.
- [ ] **Step 2: Write failing tests**: `\sh -> ʃ`, `\ng -> ŋ`, `\s{ -> ɛ` (via `praatStep`, typing char by char); `\` alone returns `null`; `\zz` unchanged; a sequence that is both complete and a prefix of a longer one returns `pending: true` then converts on flush; X-SAMPA `S -> ʃ`, `@ -> ə`, `r\ -> ɹ`, ``s` -> ʂ``, `ab` unchanged; `convertXsampaText('S N')` -> `'ʃ ŋ'`.
- [ ] **Step 3: Data tests** (same file): every value is a non-empty string of valid code points; Praat keys start with `\`; the set of keys that are both complete and a strict prefix of another key is printed and asserted equal to a fixed list (record the list from the generated data).
- [ ] **Step 4: Run** `npx vitest run test/vitest/symbol-convert.test.ts`. Expected: FAIL.
- [ ] **Step 5: Implement** the four functions in `symbol-convert.ts` over the JSON. Longest-match via descending key length.
- [ ] **Step 6: Run** same. Expected: PASS.
- [ ] **Step 7: Commit** `feat: Praat and X-SAMPA conversion engines`.

### Task 3: Palette data and schema test

**Files:**
- Create: `src/palettes/types.ts`, `src/palettes/ipa.json`, `src/palettes/ext-ipa.json`, `src/palettes/prosodic.json`, `src/palettes/index.ts`
- Test: `test/vitest/palettes.test.ts`

**Interfaces:**
- Produces (`types.ts`): `interface PaletteKey { symbol: string; name: string; combining?: boolean }`, `interface PaletteGroup { id: string; titleKey: string; rows?: (PaletteKey | null)[][]; keys?: PaletteKey[] }` (`rows` for grid layouts such as place × manner, `null` = empty cell), `interface Palette { id: string; titleKey: string; groups: PaletteGroup[] }`.
- `index.ts`: `export const palettes: Palette[]` ordered IPA, Extended IPA, Prosodic.

- [ ] **Step 1: Write failing tests**: every key has non-empty `symbol` and `name`; `symbol` code points valid; symbols unique within a palette; every `titleKey` exists in `en.json` and `sv.json`; combining keys are marked `combining`.
- [ ] **Step 2: Run** `npx vitest run test/vitest/palettes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Author data** following the IPA chart (consonants place × manner, vowels, diacritics, suprasegmentals, tones), the 2008 Extended IPA chart, and Prosodic = ToBI (H*, L*, L+H*, H-, L-, H%, L%, ...), INTSINT (T, M, B, H, L, U, D, S), Gibbon 1997 handbook symbols (curated from the cited page). Add `titleKey` strings to both i18n files.
- [ ] **Step 4: Run** same. Expected: PASS.
- [ ] **Step 5: Commit** `feat: IPA, extended IPA and prosodic palette data`.

### Task 4: Palette store

**Files:**
- Create: `src/svelte-app/stores/palette.svelte.ts`
- Test: `test/vitest/palette-store.test.ts`

**Interfaces:**
- Consumes: `insertAtCaret`, `replaceValue` (Task 1); `viewStateService.getcurClickLevelName()`, `viewStateService.getCurAttrDef(levelName)`, `configProviderService.getLevelDefinition(levelName).attributeDefinitions` (array of `{ name, legalLabels? }`), `safeGetItem`/`safeSetItem`.
- Produces:
  - `paletteState`: reactive getters `open: boolean`, `tab: string`, `xsampa: boolean`, `activeInput: HTMLInputElement | HTMLTextAreaElement | null`.
  - `togglePalette()`, `setTab(id: string)`, `setXsampa(on: boolean)` (persist keys `artic.palette.open|tab|xsampa`).
  - `isLabelEditor(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement` — matches `textarea.artic-label-edit`, `.artic-largetextinputfield textarea`, and the hierarchy label input (builder: find its selector in `EmuHierarchy.svelte` and add it).
  - `initPaletteTracking(): () => void` — adds a delegated `focusin` listener on `document` updating `activeInput` (clears it on `focusout` only when focus moves to a non-editor outside the panel); returns a disposer.
  - `legalLabels(): string[] | undefined` — for the marked level and `getCurAttrDef` attribute; `undefined` when absent or empty array.
  - `pickSymbol(symbol: string)` -> `insertAtCaret(activeInput, symbol)`; `pickLabel(label: string)` -> `replaceValue(activeInput, label)`. Both no-ops with no `activeInput`.

- [ ] **Step 1: Write failing tests**: focusin on a `.artic-label-edit` textarea sets `activeInput`, focusin on an unrelated input does not; `pickSymbol` with no active input does not throw; `legalLabels` returns `undefined` for `[]`; persisted `tab`/`xsampa` round-trip through storage.
- [ ] **Step 2: Run** `npx vitest run test/vitest/palette-store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Mock the services in the test the way existing vitest specs do (see `test/vitest/setup.ts`).
- [ ] **Step 4: Run** same. Expected: PASS.
- [ ] **Step 5: Commit** `feat: palette store with active input tracking`.

### Task 5: Converter wiring

**Files:**
- Create: `src/svelte-app/utils/palette-converter.ts`
- Test: `test/vitest/palette-converter.test.ts`

**Interfaces:**
- Consumes: `praatStep`, `praatFlush`, `convertXsampaText` (Task 2); `isLabelEditor`, `paletteState.xsampa` (Task 4).
- Produces: `initPaletteConverter(): () => void` — registers on `document`: `input` listener (capture) running `praatStep` on label editors and writing the result with `setRangeText`-style replacement, remembering `{ raw, converted, caret }` for backspace-restore; capture-phase `keydown` for `Backspace` (restore if the last action was the immediate conversion and text/caret unchanged), `Enter` and space (flush Praat pending, then X-SAMPA if on); `focusout` (same flush). Skips everything when `event.isComposing`. Any other key or caret change clears the restore state. Registered in capture phase so it runs before existing Enter-commit handling.

- [ ] **Step 1: Write failing tests** (jsdom textarea): typing `\sh` char by char yields `ʃ`; Backspace right after restores `\sh`; Backspace after another key does not restore; X-SAMPA off: `S` + Enter unchanged; X-SAMPA on: `S` + Enter -> `ʃ` before a bubbling keydown handler registered afterwards sees the value; composing input untouched; removing the textarea mid-sequence then typing elsewhere does not throw.
- [ ] **Step 2: Run** `npx vitest run test/vitest/palette-converter.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with a module-level `lastConversion` record; disposer removes all listeners.
- [ ] **Step 4: Run** same. Expected: PASS.
- [ ] **Step 5: Verify ordering against the real handler**: read `handleglobalkeystrokes.service.ts` where Enter commits the label (around lines 99 and 360) and confirm the listener there is bound on `document`/`window` bubbling. If it is capture-phase or on the element, adjust registration (document in the plan PR notes).
- [ ] **Step 6: Commit** `feat: Praat and X-SAMPA converters on label editors`.

### Task 6: Panel UI, toolbar toggle, layout

**Files:**
- Create: `src/svelte-app/components/PalettePanel.svelte`
- Modify: `src/svelte-app/App.svelte` (mount panel in `.artic-main`; call `initPaletteTracking` and `initPaletteConverter` on mount, dispose on destroy), `src/svelte-app/components/shell/Toolbar.svelte` and `shell/toolbar-actions.ts` (toggle button), `src/svelte-app/components/ui/icons.ts` (add `palette` icon, e.g. `faKeyboard`), `src/i18n/en.json`, `src/i18n/sv.json`, shell SCSS for the drawer (tokens only)
- Test: `test/vitest/palette-panel.test.ts`

**Interfaces:**
- Consumes: `palettes` (Task 3); `paletteState`, `togglePalette`, `setTab`, `setXsampa`, `legalLabels`, `pickSymbol`, `pickLabel` (Task 4); `Button`, `Badge`, `tr()`.
- Produces: `PalettePanel.svelte` (no props). Renders nothing when closed (drawer width 0 so the layout reflows). When `legalLabels()` is defined: header plus one button per label, no tabs, no X-SAMPA toggle. Otherwise tabs, grouped keys, X-SAMPA toggle. Keys: `<button onmousedown={e => e.preventDefault()} onclick={...} title="{name} (U+XXXX)" disabled={!activeInput}>`.
- Element IDs: keep those in Appendix F of the redesign plan; new IDs `artic-palette-panel`, `artic-palette-toggle`.

- [ ] **Step 1: Write failing component tests**: closed renders nothing; open shows three tabs; clicking a key with an active textarea inserts the symbol and the textarea is still `document.activeElement`; `mousedown` on a key is default-prevented; legal labels defined -> only label buttons, tabs absent; no active input -> keys `disabled`.
- [ ] **Step 2: Run** `npx vitest run test/vitest/palette-panel.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the component, toolbar toggle (action calls `togglePalette()`, `aria-pressed`), i18n strings (tab titles, toggle, X-SAMPA label, aria texts) in both languages, and the push-layout CSS. Canvases must redraw on drawer open/close: call `invalidate()` from `app-state.svelte` in the toggle and verify spectrogram/levels resize.
- [ ] **Step 4: Run** `npm run test:vitest && npm run lint:tokens`. Expected: PASS.
- [ ] **Step 5: Manual verification** with the dev server (`npm start`, example server per CLAUDE.md): open panel, mark a segment, press Enter to edit, click keys, type `\sh`, toggle X-SAMPA; check light and dark themes; check a schema level with `legalLabels` shows the label picker.
- [ ] **Step 6: Visual tests** `npm run test:visual`. Expected: no unintended diffs (update baselines only for the toolbar change, after review).
- [ ] **Step 7: Commit** `feat: slide-out symbol palette panel`.

### Task 7: Final verification

- [ ] **Step 1:** `npm test && npm run lint:tokens`. Expected: all green.
- [ ] **Step 2:** `npm run build:svelte`. Expected: builds.
- [ ] **Step 3:** Update `CLAUDE.md` "Theming and shell" paragraph with one line on palettes (`src/palettes/`, `palette.svelte.ts`). Commit `docs: note palette panel`.
