import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { WebSocketHandlerService } from '../../../src/core/services/websocket-handler.service';
import { eventBus } from '../../../src/core/util/event-bus';

/** Stands in for the browser's WebSocket; tests drive its events by hand. */
class FakeSocket {
	static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
	static instances: FakeSocket[] = [];
	readyState = FakeSocket.CONNECTING;
	sent: any[] = [];
	onopen: any; onmessage: any; onerror: any; onclose: any;
	constructor(public url: string) { FakeSocket.instances.push(this); }
	send(data: string) { this.sent.push(JSON.parse(data)); }
	close() { this.readyState = FakeSocket.CLOSED; this.onclose?.({ code: 1000, wasClean: true }); }
	open() { this.readyState = FakeSocket.OPEN; this.onopen?.({}); }
	drop(code = 1006) { this.readyState = FakeSocket.CLOSED; this.onclose?.({ code, wasClean: code !== 1006 }); }
	reply(data: any) { this.onmessage?.({ data: JSON.stringify(data) }); }
}

const last = () => FakeSocket.instances[FakeSocket.instances.length - 1];

function events(...types: string[]) {
	const seen: Array<{ type: string; data: any }> = [];
	const subs = types.map((type) => eventBus.on(type).subscribe((data) => seen.push({ type, data })));
	return { seen, stop: () => subs.forEach((s) => s.unsubscribe()) };
}

let svc: WebSocketHandlerService;
let uuid = 0;

beforeEach(async () => {
	vi.useFakeTimers();
	FakeSocket.instances = [];
	vi.stubGlobal('WebSocket', FakeSocket);
	svc = new WebSocketHandlerService();
	svc.initDeps({
		ConfigProviderService: { vals: { main: { serverTimeoutInterval: 30000 } } },
		UuidService: { new: () => 'cb' + (++uuid) },
		ModalService: { open: vi.fn(() => Promise.resolve()) },
	} as any);
	const connected = svc.initConnect('wss://example.test');
	last().open();
	await connected;
});

afterEach(() => {
	svc.closeConnect();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('WebSocketHandlerService: a lost connection', () => {
	it('is reopened with backoff, and reported lost and restored', () => {
		const ev = events('connectionLost', 'connectionRestored');
		last().drop(1006);
		expect(ev.seen).toEqual([{ type: 'connectionLost', data: expect.objectContaining({ code: 1006, retrying: true }) }]);
		expect(svc.isConnected()).toBe(false);
		expect(svc.isReconnecting()).toBe(true);

		vi.advanceTimersByTime(999);
		expect(FakeSocket.instances).toHaveLength(1);
		vi.advanceTimersByTime(1);
		expect(FakeSocket.instances).toHaveLength(2);

		// server still down: the next attempt waits longer
		last().drop(1006);
		vi.advanceTimersByTime(1999);
		expect(FakeSocket.instances).toHaveLength(2);
		vi.advanceTimersByTime(1);
		expect(FakeSocket.instances).toHaveLength(3);

		last().open();
		expect(svc.isConnected()).toBe(true);
		expect(svc.isReconnecting()).toBe(false);
		expect(ev.seen.map((e) => e.type)).toEqual(['connectionLost', 'connectionRestored']);
		ev.stop();
	});

	it('also reconnects after a server restart (1012)', () => {
		last().drop(1012);
		vi.advanceTimersByTime(1000);
		expect(FakeSocket.instances).toHaveLength(2);
	});

	it('fails the requests in flight, without resetting anything', async () => {
		const pending = svc.getBundle('b', 's');
		last().drop(1006);
		await expect(pending).rejects.toMatchObject({ status: { type: 'ERROR:CONNECTION' } });
	});

	it('refuses requests while disconnected', async () => {
		last().drop(1006);
		await expect(svc.saveBundle({})).rejects.toMatchObject({ status: { type: 'ERROR:CONNECTION' } });
	});

	it('stops retrying when the server refuses on policy (1008), until asked', () => {
		const ev = events('connectionLost');
		last().drop(1008);
		expect(ev.seen[0].data).toMatchObject({ code: 1008, retrying: false });
		vi.advanceTimersByTime(120000);
		expect(FakeSocket.instances).toHaveLength(1);

		svc.reconnectNow();
		expect(FakeSocket.instances).toHaveLength(2);
		ev.stop();
	});

	it('stops retrying when each new connection is closed at once', () => {
		const ev = events('connectionLost');
		last().drop(1006);
		for (let i = 0; i < 3; i++) {
			vi.advanceTimersByTime(60000);
			last().open();
			last().drop(1006);
		}
		expect(ev.seen[ev.seen.length - 1].data).toMatchObject({ retrying: false });
		const count = FakeSocket.instances.length;
		vi.advanceTimersByTime(120000);
		expect(FakeSocket.instances).toHaveLength(count);
		ev.stop();
	});

	it('is not reopened after closeConnect', () => {
		svc.closeConnect();
		vi.advanceTimersByTime(120000);
		expect(FakeSocket.instances).toHaveLength(1);
		expect(svc.isReconnecting()).toBe(false);
	});

	it('ignores events of a socket that was replaced', () => {
		const old = last();
		svc.closeConnect();
		svc.initConnect('wss://example.test');
		last().open();
		const ev = events('connectionLost');
		old.drop(1006);
		expect(ev.seen).toHaveLength(0);
		expect(svc.isConnected()).toBe(true);
		ev.stop();
	});
});

describe('WebSocketHandlerService: replies', () => {
	it('resolves SUCCESS and rejects an error reply, keeping the connection', async () => {
		const ok = svc.getBundleList();
		last().reply({ callbackID: last().sent[0].callbackID, status: { type: 'SUCCESS' }, data: ['x'] });
		await expect(ok).resolves.toEqual(['x']);

		const failed = svc.saveBundle({});
		last().reply({ callbackID: last().sent[1].callbackID, status: { type: 'ERROR', message: 'not assigned' } });
		await expect(failed).rejects.toMatchObject({ status: { type: 'ERROR', message: 'not assigned' } });
		expect(svc.isConnected()).toBe(true);
	});

	it('rejects a request that times out, keeping the connection', async () => {
		const slow = svc.saveBundle({});
		vi.advanceTimersByTime(30000);
		await expect(slow).rejects.toMatchObject({ status: { type: 'ERROR:TIMEOUT' } });
		expect(svc.isConnected()).toBe(true);
	});
});
