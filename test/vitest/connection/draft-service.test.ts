import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DraftService, fingerprint } from '../../../src/core/services/draft.service';
import { eventBus } from '../../../src/core/util/event-bus';

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

function annotation(labels: string[]) {
	return { name: 'b1', annotates: 'b1.wav', sampleRate: 16000, levels: [{ name: 'Word', type: 'SEGMENT', items: labels.map((l, i) => ({ id: i + 1, labels: [{ name: 'Word', value: l }] })) }], links: [] };
}

let svc: DraftService;
let data: any;
let history: { movesAwayFromLastSave: number };
let curBndl: any;
let modalAnswer: any;
let modal: { open: ReturnType<typeof vi.fn> };
let whoAmI: ReturnType<typeof vi.fn>;

beforeEach(() => {
	vi.useRealTimers();
	data = annotation(['a']);
	history = { movesAwayFromLastSave: 0 };
	curBndl = { session: 's1', name: 'b1' };
	modalAnswer = true;
	modal = { open: vi.fn(() => Promise.resolve(modalAnswer)) };
	whoAmI = vi.fn(() => Promise.resolve({ username: 'some_user' }));
	svc = new DraftService();
	svc.initDeps({
		DataService: { getData: () => data, setData: (d: any) => { data = JSON.parse(JSON.stringify(d)); } },
		HistoryService: history,
		LoadedMetaDataService: { getCurBndl: () => curBndl },
		ConfigProviderService: { vals: { main: { comMode: 'WS', serverUrl: 'wss://artic.example.test' } } },
		WebSocketHandlerService: { whoAmI },
		ModalService: modal,
	});
	svc.start(localStorage);
});

afterEach(() => {
	// DraftService subscribes to the global bus; drop this instance's listeners
	svc.stop();
});

/** An edit of the loaded bundle, written to the draft store at once. */
async function edit(labels: string[]) {
	data = annotation(labels);
	history.movesAwayFromLastSave += 1;
	eventBus.emit('annotationChanged');
	svc.flush();
	await flushPromises();
}

function storedDrafts() {
	const out: any[] = [];
	for (let i = 0; i < localStorage.length; i++) {
		const key = localStorage.key(i)!;
		if (key.startsWith('artic.draft.v1|')) out.push({ key, draft: JSON.parse(localStorage.getItem(key)!) });
	}
	return out;
}

describe('DraftService', () => {
	it('keeps unsaved changes per user and bundle, and drops them on save', async () => {
		eventBus.emit('bundleLoaded', { bndl: curBndl });
		await flushPromises();
		await edit(['a', 'b']);

		const drafts = storedDrafts();
		expect(drafts).toHaveLength(1);
		expect(drafts[0].key).toContain('some_user');
		expect(drafts[0].key).toContain('b1');
		expect(drafts[0].draft.annotation).toEqual(annotation(['a', 'b']));

		history.movesAwayFromLastSave = 0;
		eventBus.emit('bundleSaved', { bndl: curBndl });
		await flushPromises();
		expect(storedDrafts()).toHaveLength(0);
	});

	it('offers a draft when the bundle is opened again, and restores it', async () => {
		eventBus.emit('bundleLoaded', { bndl: curBndl });
		await flushPromises();
		await edit(['a', 'b']);

		// a reload: the server still has ['a']
		data = annotation(['a']);
		history.movesAwayFromLastSave = 0;
		const restored = vi.fn();
		const sub = eventBus.on('draftRestored').subscribe(restored);
		eventBus.emit('bundleLoaded', { bndl: curBndl });
		await flushPromises();
		await flushPromises();

		expect(modal.open).toHaveBeenCalledTimes(1);
		expect(modal.open.mock.calls[0][1]).not.toContain('changed on the server');
		expect(data).toEqual(annotation(['a', 'b']));
		expect(history.movesAwayFromLastSave).toBeGreaterThan(0);
		expect(restored).toHaveBeenCalled();
		sub.unsubscribe();
	});

	it('warns when the server copy changed since the draft began', async () => {
		eventBus.emit('bundleLoaded', { bndl: curBndl });
		await flushPromises();
		await edit(['a', 'b']);

		data = annotation(['a', 'someone else']);
		history.movesAwayFromLastSave = 0;
		eventBus.emit('bundleLoaded', { bndl: curBndl });
		await flushPromises();
		await flushPromises();
		expect(modal.open.mock.calls[0][1]).toContain('changed on the server');
	});

	it('discards a draft the user declines', async () => {
		eventBus.emit('bundleLoaded', { bndl: curBndl });
		await flushPromises();
		await edit(['a', 'b']);

		data = annotation(['a']);
		history.movesAwayFromLastSave = 0;
		modalAnswer = null;
		eventBus.emit('bundleLoaded', { bndl: curBndl });
		await flushPromises();
		await flushPromises();
		expect(data).toEqual(annotation(['a']));
		expect(storedDrafts()).toHaveLength(0);
	});

	it('keeps a draft when the prompt is dismissed without an answer', async () => {
		eventBus.emit('bundleLoaded', { bndl: curBndl });
		await flushPromises();
		await edit(['a', 'b']);

		data = annotation(['a']);
		history.movesAwayFromLastSave = 0;
		modalAnswer = false;
		eventBus.emit('bundleLoaded', { bndl: curBndl });
		await flushPromises();
		await flushPromises();
		expect(storedDrafts()).toHaveLength(1);
	});

	it('silently drops a draft the server already has', async () => {
		eventBus.emit('bundleLoaded', { bndl: curBndl });
		await flushPromises();
		await edit(['a', 'b']);

		data = annotation(['a', 'b']);
		history.movesAwayFromLastSave = 0;
		eventBus.emit('bundleLoaded', { bndl: curBndl });
		await flushPromises();
		await flushPromises();
		expect(modal.open).not.toHaveBeenCalled();
		expect(storedDrafts()).toHaveLength(0);
	});

	it("does not offer one user's draft to another", async () => {
		eventBus.emit('bundleLoaded', { bndl: curBndl });
		await flushPromises();
		await edit(['a', 'b']);

		eventBus.emit('resetToInitState');
		whoAmI.mockResolvedValue({ username: 'other_user' });
		data = annotation(['a']);
		history.movesAwayFromLastSave = 0;
		eventBus.emit('bundleLoaded', { bndl: curBndl });
		await flushPromises();
		await flushPromises();
		expect(modal.open).not.toHaveBeenCalled();
	});

	it('writes the last change before the app is reset', async () => {
		eventBus.emit('bundleLoaded', { bndl: curBndl });
		await flushPromises();
		data = annotation(['a', 'c']);
		history.movesAwayFromLastSave = 1;
		eventBus.emit('annotationChanged');
		eventBus.emit('beforeResetToInitState');
		await flushPromises();
		expect(storedDrafts()[0].draft.annotation).toEqual(annotation(['a', 'c']));
	});

	it('fingerprints tell annotations apart', () => {
		expect(fingerprint(annotation(['a']))).toBe(fingerprint(annotation(['a'])));
		expect(fingerprint(annotation(['a']))).not.toBe(fingerprint(annotation(['b'])));
	});
});
