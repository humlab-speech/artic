# Symbol palette panel: design

## Intent
Annotators enter symbols not on a keyboard (IPA, extended IPA, prosodic marks) by leaving the label box, finding the symbol elsewhere, copying and pasting. Each trip breaks flow. Goal: a right-hand slide-out panel of virtual keyboards, usable without the label input ever losing focus.

## Goals
- Right-hand drawer, toggled from the toolbar, remembers open state and last tab.
- Tabs: IPA, Extended IPA (2008 chart), Prosodic (ToBI, INTSINT, Gibbon 1997 handbook symbols).
- Click a key: symbol is inserted at the caret of the active label input. Input keeps focus and caret (keys swallow `mousedown`).
- Typed shortcuts auto-convert to IPA: Praat phonetic symbols (`\sh` -> ʃ), X-SAMPA (`S` -> ʃ).
- If the marked level's attribute defines `legalLabels`, show a panel of only those labels instead of the standard keyboards.
- Theme tokens (`--sb-*`), `ui/` primitives, i18n parity (`en.json`/`sv.json`) per CLAUDE.md.

## Non-goals
Keyboard shortcuts to open or navigate the panel (mouse only, decided), search, user-defined palettes, recently-used row.

## Anti-goals
- Panel stealing focus or blurring the edit area (edit may commit on blur).
- Silently altering labels that are not IPA (see X-SAMPA).

## Decided behaviour
**Insertion target:** focused label textarea (`LevelService.openEditArea`), hierarchy label input, or `LargeTextFieldInput`. No active input: keys disabled and greyed. Descoped after review: the drawer is not reachable by mouse while the hierarchy modal is open, so the hierarchy label input gets the typed Praat/X-SAMPA converters only.

**Palette data:** JSON in `src/palettes/`, one generic `PalettePanel` renders any file. Keys show the symbol; tooltip shows name and code point. Grouped as on the charts (consonants place x manner, vowels, diacritics, suprasegmentals, tones). Combining diacritics shown on a dotted circle and inserted bare so they attach to the preceding character. Group/tab names in i18n; symbol names English only.

**Praat shortcuts:** always on. Backslash-prefixed, so unambiguous. Converts when the sequence is complete and no longer sequence extends it. Backspace immediately after a conversion restores the raw text.

**X-SAMPA:** opt-in toggle in the panel header, off by default, remembered. When on, converts at word end (space, Enter, blur) using greedy longest match. Never mid-word, so prefix ambiguity (`r`, `r\`, `r\``) does not arise.

**Conversion mechanism:** one `input` listener on the active text field. Tables are JSON (source sequence -> IPA) generated from the Praat and X-SAMPA pages.

**Legal labels:** source is `attributeDefinitions[i].legalLabels` (already validated in `handleglobalkeystrokes.service`, exact match required). Panel is chosen by the marked level (`ViewStateService.curClickLevelName`) and the attribute being edited. If that attribute has `legalLabels`, show a button per label in place of the tabs, in schema order. Display happens on marking the level; buttons are active only while editing. A click replaces the whole field content (not caret insert). Conversions still run first, then the existing validation applies.

## Constraints
- Svelte 5 + TS, no new dependencies. Colour/font literals only under `src/core/theme/` (`npm run lint:tokens`).
- Keep service layer framework-agnostic; panel state in a store (`stores/`).
- Do not change existing key handling: `cursorInTextField` / `isEditing` semantics stay.

## Tests
- Caret insertion unit test (selection range replaced, caret after symbol).
- Data tests: every palette and conversion entry is a valid non-empty code point; no ambiguous complete/prefix pair except known X-SAMPA cases.
- Conversion tests: Praat complete/prefix wait, backspace restore; X-SAMPA word-end longest match.
- Legal-label panel selection per level/attribute.

## Left to the builder
Exact layout and styling of keys; symbol inventories beyond the named charts; toolbar icon (from `ui/icons.ts`); which attribute counts as "being edited" when a level has several (default: primary attribute, if no edit is open).

## Wiring (author's calls after builder check)
- Edit textareas are created imperatively by `LevelService.createEditAreaElement`, so do not patch it. A new `activeInput` store tracks the last focused label editor (textarea/input) via a delegated `focusin` listener. Adding new state is allowed; existing `isEditing`/`cursorInTextField` stay untouched.
- The edited attribute comes from `ViewStateService.getCurAttrDef(levelName)`.
- Converters are delegated `input` and capture-phase `keydown` (Enter) / `focusout` listeners on `document`, so X-SAMPA word-end conversion runs before the existing Enter handling commits. Builder must verify the ordering against the real handlers.
- Praat conversion is decided on the next non-matching character, or at Enter/blur/space if still pending. No timeout. Backspace-restore only works as the very next key; anything else clears it.
- Legal-label click is a programmatic replacement and skips the converters (labels are exact strings); validation applies at commit.
- X-SAMPA toggle is global, shown in the panel header. Beyond that, only the normal undo applies.
- Conversion tables: one-time generator script committed under `scripts/`, output JSON committed, sources credited in `docs/THIRD-PARTY-NOTICES.md`. Prosodic inventories are curated by the builder from the named sources.
- Layout: builder may change `shell/` layout containers for the push drawer and must keep the visual tests green.

## Open calls (author's, not agreed)
- Legal-label click replaces the field but does not auto-commit (Enter commits).
- Drawer pushes layout rather than overlapping.
- Initial prosodic set: ToBI, INTSINT, Gibbon handbook.
