import { eventBus } from '../util/event-bus';
import { t } from '../util/i18n';

/**
 * Keeps unsaved annotation changes in the browser (localStorage), so that they
 * survive what the open page does not: a reload, a closed tab, a crash, or a
 * reset after the server could not be reached.
 *
 * Only for bundles from a server (comMode WS). A draft is written shortly after
 * each change and removed when the bundle is saved or its changes are
 * discarded. When a bundle is opened and a draft of it exists, the user is
 * asked whether to restore it; a restored draft is unsaved work like any other
 * and reaches the server through the normal Save.
 *
 * A draft belongs to one server, project, user, session and bundle. The user
 * is asked of the server (WHOAMI, a VISP extension); a server without it gets
 * drafts per browser, not per user. A draft records a fingerprint of the
 * annotation it started from, so a restore can warn when the server's copy has
 * changed since.
 *
 * SSFF track edits are not kept: only the annotation.
 */

const PREFIX = 'artic.draft.v1|';
const WRITE_DELAY_MS = 1000;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

interface Draft {
	v: 1;
	savedAt: number;
	baseFingerprint: string;
	annotation: any;
}

/** FNV-1a over the JSON: enough to tell two annotations apart, not a security measure. */
export function fingerprint(annotation: any): string {
	const json = JSON.stringify(annotation ?? null);
	let hash = 0x811c9dc5;
	for (let i = 0; i < json.length; i++) {
		hash ^= json.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return json.length + ':' + (hash >>> 0).toString(16);
}

function cookieValue(name: string): string {
	try {
		for (const part of document.cookie.split(';')) {
			const [key, ...rest] = part.trim().split('=');
			if (key === name) return decodeURIComponent(rest.join('='));
		}
	} catch (e) { /* no cookies */ }
	return '';
}

export class DraftService {
	DataService!: any;
	HistoryService!: any;
	LoadedMetaDataService!: any;
	ConfigProviderService!: any;
	WebSocketHandlerService!: any;
	ModalService!: any;

	private storage: Storage | null = null;
	private userPromise: Promise<string> | null = null;
	private baseFingerprint = '';
	private writeTimer: ReturnType<typeof setTimeout> | null = null;
	private pendingWrite: (() => void) | null = null;
	private reportedStorageFailure = false;
	private started = false;
	private subscriptions: Array<{ unsubscribe: () => void }> = [];
	private onPageHide = () => this.flush();

	initDeps(deps: {
		DataService: any; HistoryService: any; LoadedMetaDataService: any;
		ConfigProviderService: any; WebSocketHandlerService: any; ModalService: any;
	}) {
		Object.assign(this, deps);
	}

	/** Subscribes to the app's events. Call once, after initDeps. */
	public start(storage: Storage | null = (typeof localStorage !== 'undefined' ? localStorage : null)) {
		if (this.started) return;
		this.started = true;
		this.storage = storage;
		this.pruneOld();
		this.subscriptions = [
			eventBus.on('bundleLoaded').subscribe((data: any) => { this.onBundleLoaded(data?.bndl); }),
			eventBus.on('annotationChanged').subscribe(() => { this.scheduleWrite(); }),
			eventBus.on('bundleSaved').subscribe((data: any) => { this.onSavedOrDiscarded(data?.bndl, true); }),
			eventBus.on('draftDiscarded').subscribe((data: any) => { this.onSavedOrDiscarded(data?.bndl, false); }),
			eventBus.on('beforeResetToInitState').subscribe(() => { this.flush(); }),
			eventBus.on('resetToInitState').subscribe(() => { this.userPromise = null; }),
		];
		if (typeof window !== 'undefined') {
			// the last change before a reload or close must not wait for the timer
			window.addEventListener('pagehide', this.onPageHide);
		}
	}

	/** Undoes start() (tests). */
	public stop() {
		this.cancelWrite();
		this.subscriptions.forEach((s) => s.unsubscribe());
		this.subscriptions = [];
		if (typeof window !== 'undefined') window.removeEventListener('pagehide', this.onPageHide);
		this.started = false;
	}

	private active() {
		return this.storage !== null && this.ConfigProviderService.vals?.main?.comMode === 'WS';
	}

	private user(): Promise<string> {
		if (!this.userPromise) {
			this.userPromise = this.WebSocketHandlerService.whoAmI().then(
				(data: any) => (typeof data?.username === 'string' ? data.username : ''),
				(err: any) => {
					// a connection problem says nothing about the user: ask again next time
					if (err?.status?.type === 'ERROR:CONNECTION' || err?.status?.type === 'ERROR:TIMEOUT') {
						this.userPromise = null;
						return Promise.reject(err);
					}
					return ''; // a stock EMU-webApp server: drafts per browser
				},
			);
		}
		return this.userPromise;
	}

	private keyFor(bndl: any, user: string): string {
		const projectId = new URLSearchParams(window.location.search).get('projectId') || cookieValue('projectId');
		return PREFIX + [this.ConfigProviderService.vals.main.serverUrl, projectId, user, bndl.session, bndl.name]
			.map((part) => encodeURIComponent(String(part ?? '')))
			.join('|');
	}

	private read(key: string): Draft | null {
		try {
			const raw = this.storage!.getItem(key);
			if (!raw) return null;
			const draft = JSON.parse(raw);
			return draft && draft.v === 1 && draft.annotation ? draft : null;
		} catch (e) {
			return null;
		}
	}

	private remove(key: string) {
		try { this.storage!.removeItem(key); } catch (e) { /* nothing to remove */ }
	}

	private pruneOld() {
		if (!this.storage) return;
		try {
			const now = Date.now();
			const keys: string[] = [];
			for (let i = 0; i < this.storage.length; i++) {
				const key = this.storage.key(i);
				if (key && key.startsWith(PREFIX)) keys.push(key);
			}
			for (const key of keys) {
				const draft = this.read(key);
				if (!draft || now - draft.savedAt > MAX_AGE_MS) this.remove(key);
			}
		} catch (e) { /* storage unavailable */ }
	}

	private cancelWrite() {
		if (this.writeTimer !== null) clearTimeout(this.writeTimer);
		this.writeTimer = null;
		this.pendingWrite = null;
	}

	/** Writes a scheduled draft now, if there is one. */
	public flush() {
		const write = this.pendingWrite;
		this.cancelWrite();
		if (write) write();
	}

	private scheduleWrite() {
		if (!this.active()) return;
		const bndl = this.LoadedMetaDataService.getCurBndl();
		if (!bndl || bndl.name === undefined) return;
		const base = this.baseFingerprint;
		this.cancelWrite();
		this.pendingWrite = () => {
			// changes of a bundle that is no longer open are not this one's
			if (this.LoadedMetaDataService.getCurBndl() !== bndl) return;
			const unchanged = this.HistoryService.movesAwayFromLastSave === 0;
			// serialised now, before the user changes it further
			const annotation = unchanged ? null : JSON.parse(JSON.stringify(this.DataService.getData()));
			this.user().then((user) => {
				const key = this.keyFor(bndl, user);
				if (unchanged) {
					this.remove(key);
					return;
				}
				const draft: Draft = { v: 1, savedAt: Date.now(), baseFingerprint: base, annotation };
				try {
					this.storage!.setItem(key, JSON.stringify(draft));
				} catch (e) {
					console.warn('Could not keep unsaved changes in the browser:', e);
					if (!this.reportedStorageFailure) {
						this.reportedStorageFailure = true;
						eventBus.emit('draftStoreFailed');
					}
				}
			}, () => { /* who the user is could not be asked: the next change tries again */ });
		};
		this.writeTimer = setTimeout(() => this.flush(), WRITE_DELAY_MS);
	}

	private onSavedOrDiscarded(bndl: any, saved: boolean) {
		this.cancelWrite();
		if (saved) this.baseFingerprint = fingerprint(this.DataService.getData());
		if (!this.active() || !bndl) return;
		this.user().then((user) => this.remove(this.keyFor(bndl, user)), () => {});
	}

	private onBundleLoaded(bndl: any) {
		this.cancelWrite();
		this.baseFingerprint = fingerprint(this.DataService.getData());
		if (!this.active() || !bndl) return;
		const base = this.baseFingerprint;
		this.user().then((user) => {
			if (this.LoadedMetaDataService.getCurBndl() !== bndl) return;
			const key = this.keyFor(bndl, user);
			const draft = this.read(key);
			if (!draft) return;
			if (fingerprint(draft.annotation) === base) {
				// nothing in it that the server does not already have
				this.remove(key);
				return;
			}
			const when = new Date(draft.savedAt).toLocaleString();
			let message = t('draft.restorePrompt', { bundle: bndl.session + ':' + bndl.name, when });
			if (draft.baseFingerprint !== base) {
				message += ' ' + t('draft.restoreStale');
			}
			this.ModalService.open('views/confirmModal.html', message).then((restore: any) => {
				if (this.LoadedMetaDataService.getCurBndl() !== bndl) return;
				if (restore) {
					this.restore(draft);
				} else if (restore === null) {
					// the Cancel button; Escape and the close button resolve false
					// and keep the draft, to be offered again
					this.remove(key);
				}
			});
		}, () => {});
	}

	private restore(draft: Draft) {
		this.DataService.setData(draft.annotation);
		// unsaved again: Save sends it, and leaving the bundle asks first
		this.HistoryService.movesAwayFromLastSave = Math.max(1, this.HistoryService.movesAwayFromLastSave);
		eventBus.emit('draftRestored');
	}
}

export const draftService = new DraftService();
