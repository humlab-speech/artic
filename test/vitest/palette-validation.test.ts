import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Integration: palette picks and converter changes against the real HandleGlobalKeyStrokes
// keyup validation and Enter commit, with minimal fakes for the services it reads.
const h = vi.hoisted(() => {
	const s = {
		svc: null as any,
		editing: true,
		saving: true,
		legal: ['a', 'ʃ'] as string[] | undefined,
		renamed: [] as string[],
		modal: [] as string[],
	};
	const viewState = {
		menuOpen: false,
		mouseInEmuWebApp: true,
		hierarchyState: { isShown: () => false },
		isEditing: () => s.editing,
		setEditing: (v: boolean) => { s.editing = v; },
		getcursorInTextField: () => false,
		isSavingAllowed: () => s.saving,
		setSavingAllowed: (v: boolean) => { s.saving = v; },
		getcurClickLevelName: () => 'Phonetic',
		getCurAttrIndex: () => 0,
		getCurAttrDef: () => 'Phonetic',
		setlastKeyCode: () => {},
		setcurClickItem: () => {},
	};
	const config = {
		vals: {
			keyMappings: { esc: 27, createNewItemAtSelection: 13, shift: 16, alt: 18 },
			main: { catchMouseForKeyBinding: false },
			restrictions: { useLargeTextInputField: false },
		},
		getLevelDefinition: () => ({ attributeDefinitions: [{ name: 'Phonetic', legalLabels: s.legal }] }),
	};
	const level = {
		getlasteditArea: () => '_1',
		getlastID: () => 1,
		getItemFromLevelById: () => ({ id: 1, labels: [{ name: 'Phonetic', value: 'old' }] }),
		renameLabel: (_l: string, _id: number, _i: number, v: string) => { s.renamed.push(v); },
		deleteEditArea: () => { document.querySelector('._1')?.remove(); s.editing = false; },
	};
	const history = { addObjToUndoStack: () => {}, addCurChangeObjToUndoStack: () => {} };
	const modal = { open: (_v: string, msg: string) => { s.modal.push(msg); } };
	return { s, viewState, config, level, history, modal };
});

vi.mock('../../src/svelte-app/stores/services', () => ({
	viewStateService: h.viewState,
	configProviderService: h.config,
	levelService: h.level,
	handleGlobalKeystrokesService: { revalidateEditArea: () => h.s.svc.revalidateEditArea() },
}));

import { HandleGlobalKeyStrokes } from '../../src/core/services/handleglobalkeystrokes.service';
import { initPaletteTracking, pickLabel, pickSymbol, setXsampa } from '../../src/svelte-app/stores/palette.svelte';
import { initPaletteConverter } from '../../src/svelte-app/utils/palette-converter';

let stop: Array<() => void> = [];
let ta: HTMLTextAreaElement;

function editor(value = ''): HTMLTextAreaElement {
	const el = document.createElement('textarea');
	el.id = '_1';
	el.className = '_1 artic-label-edit';
	el.value = value;
	document.body.appendChild(el);
	el.focus();
	el.setSelectionRange(0, value.length);
	return el;
}

const code = (ch: string) => (ch === '\\' ? 220 : ch.toUpperCase().charCodeAt(0));

/** Browser-like typing; `keyup: false` models a value change the keyup handler never sees. */
function type(el: HTMLTextAreaElement, s: string, keyup = true): void {
	for (const ch of s) {
		el.dispatchEvent(new KeyboardEvent('keydown', { key: ch, keyCode: code(ch), bubbles: true, cancelable: true }));
		const start = el.selectionStart!;
		el.value = el.value.slice(0, start) + ch + el.value.slice(el.selectionEnd!);
		el.setSelectionRange(start + 1, start + 1);
		el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ch }));
		if (keyup) el.dispatchEvent(new KeyboardEvent('keyup', { key: ch, keyCode: code(ch), bubbles: true }));
	}
}

function enter(el: HTMLTextAreaElement): void {
	el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
}

beforeEach(() => {
	Object.assign(h.s, { editing: true, saving: true, legal: ['a', 'ʃ'], renamed: [], modal: [] });
	const svc: any = new HandleGlobalKeyStrokes();
	svc.initDeps({
		ViewStateService: h.viewState, ConfigProviderService: h.config, LevelService: h.level,
		HistoryService: h.history, ModalService: h.modal,
		HierarchyManipulationService: {}, HierarchyLayoutService: {}, SoundHandlerService: {},
		DataService: {}, LinkService: {}, AnagestService: {}, DbObjLoadSaveService: {}, BrowserDetectorService: {},
	});
	svc.bindGlobalKeys();
	h.s.svc = svc;
	setXsampa(false);
	stop = [initPaletteTracking(), initPaletteConverter(), () => svc.dispose()];
	ta = editor();
});
afterEach(() => {
	stop.forEach((f) => f());
	document.body.innerHTML = '';
});

describe('validation after programmatic changes', () => {
	it('keyup still validates typed text', () => {
		type(ta, 'x');
		expect(h.s.saving).toBe(false);
		expect(ta.classList.contains('is-invalid')).toBe(true);
	});

	it('illegal typed text, then a legal label click, then Enter commits the label', () => {
		type(ta, 'x');
		expect(h.s.saving).toBe(false);
		pickLabel('a');
		expect(h.s.saving).toBe(true);
		expect(ta.classList.contains('is-valid')).toBe(true);
		expect(ta.classList.contains('is-invalid')).toBe(false);
		enter(ta);
		expect(h.s.modal).toEqual([]);
		expect(h.s.renamed).toEqual(['a']);
	});

	it('a palette symbol that makes the value illegal is rejected on Enter', () => {
		type(ta, 'a');
		expect(h.s.saving).toBe(true);
		pickSymbol('ə');
		expect(h.s.saving).toBe(false);
		enter(ta);
		expect(h.s.renamed).toEqual([]);
		expect(h.s.modal.length).toBe(1);
	});

	it('converter output that becomes legal is validated before Enter', () => {
		type(ta, 'x');
		expect(h.s.saving).toBe(false);
		ta.setSelectionRange(0, 1);
		type(ta, '\\sh', false);
		expect(ta.value).toBe('ʃ');
		expect(h.s.saving).toBe(true);
		enter(ta);
		expect(h.s.renamed).toEqual(['ʃ']);
	});

	it('converter output that becomes illegal is rejected on Enter', () => {
		type(ta, 'a');
		type(ta, '\\sh', false);
		expect(ta.value).toBe('aʃ');
		expect(h.s.saving).toBe(false);
		enter(ta);
		expect(h.s.renamed).toEqual([]);
		expect(h.s.modal.length).toBe(1);
	});

	it('a rejected commit does not reject the next editor', async () => {
		type(ta, 'x');
		enter(ta);
		expect(h.s.modal.length).toBe(1);
		expect(h.s.saving).toBe(false);
		h.s.editing = true;
		ta = editor('a');
		await Promise.resolve();
		expect(h.s.saving).toBe(true);
		enter(ta);
		expect(h.s.renamed).toEqual(['a']);
	});
});
