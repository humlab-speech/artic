import { t } from '../util/i18n';
import { eventBus } from '../util/event-bus';
import { scheduleUpdate } from '../util/schedule-update';

export class WebSocketHandlerService{
	private HistoryService: any;
	private SsffParserService: any;
	private ConfigProviderService: any;
	private ViewStateService: any;
	private WavParserService: any;
	private SoundHandlerService: any;
	private EspsParserService: any;
	private UuidService: any;
	private BinaryDataManipHelperService: any;
	private SsffDataService: any;
	private ModalService: any;

	private callbacks: any;
	private conPromise: { resolve: (value: any) => void; reject: (reason: any) => void } | null;
	private connected: boolean;
	public ws: any;

	/*
	 * Reconnecting. The server keeps no state per connection (every request is
	 * authenticated on its own), so after a drop the app can carry on over a new
	 * socket. Losing the connection therefore never resets the app: in-flight
	 * requests fail (their callers keep the user's work), 'connectionLost' is
	 * emitted, and the socket is reopened with backoff until it is back
	 * ('connectionRestored') or closeConnect() is called.
	 */
	private url: string | null;
	private closingOnPurpose: boolean;
	private reconnecting: boolean;
	private reconnectAttempt: number;
	private reconnectTimer: ReturnType<typeof setTimeout> | null;
	private lastOpenedAt: number;
	private quickDrops: number;
	private static readonly RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 15000, 30000];
	// connections that close this soon after opening were refused, not lost; after
	// MAX_QUICK_DROPS of them in a row, retrying stops until the user asks again
	private static readonly REFUSED_WITHIN_MS = 2000;
	private static readonly MAX_QUICK_DROPS = 3;
	// close codes after which retrying cannot help: policy (signed out, no project), or protocol
	private static readonly FATAL_CLOSE_CODES = new Set([1002, 1003, 1007, 1008]);

	constructor(){
		this.callbacks = {} as any;
		this.conPromise = null;
		this.connected = false;
		this.ws = {} as any;
		this.url = null;
		this.closingOnPurpose = false;
		this.reconnecting = false;
		this.reconnectAttempt = 0;
		this.reconnectTimer = null;
		this.lastOpenedAt = 0;
		this.quickDrops = 0;
		if (typeof window !== 'undefined') {
			// coming back online, or back to a tab the browser throttled: try at once
			window.addEventListener('online', () => this.reconnectNow());
			document.addEventListener('visibilitychange', () => {
				if (document.visibilityState === 'visible') this.reconnectNow();
			});
		}
	}

	public initDeps(deps: {
		HistoryService: any; SsffParserService: any; ConfigProviderService: any;
		ViewStateService: any; WavParserService: any; SoundHandlerService: any;
		EspsParserService: any; UuidService: any; BinaryDataManipHelperService: any;
		SsffDataService: any; ModalService: any;
	}) {
		this.HistoryService = deps.HistoryService;
		this.SsffParserService = deps.SsffParserService;
		this.ConfigProviderService = deps.ConfigProviderService;
		this.ViewStateService = deps.ViewStateService;
		this.WavParserService = deps.WavParserService;
		this.SoundHandlerService = deps.SoundHandlerService;
		this.EspsParserService = deps.EspsParserService;
		this.UuidService = deps.UuidService;
		this.BinaryDataManipHelperService = deps.BinaryDataManipHelperService;
		this.SsffDataService = deps.SsffDataService;
		this.ModalService = deps.ModalService;
	}

	/**
	 * A reply settles its request: SUCCESS resolves it, anything else rejects it
	 * with the reply ({status: {type, message}}). What a failure means is for the
	 * caller to decide; a failed save must not throw away the user's work.
	 */
	private listener(data) {
		var messageObj = data;
		if (this.callbacks.hasOwnProperty(messageObj.callbackID)) {
			const pending = this.callbacks[messageObj.callbackID];
			delete this.callbacks[messageObj.callbackID];
			clearTimeout(pending.timer);
			if (messageObj.status && messageObj.status.type === 'SUCCESS') {
				scheduleUpdate(() => { pending.cb.resolve(messageObj.data); });
			} else {
				const status = messageObj.status ?? { type: 'ERROR', message: t('msg.wsUnknownJson') };
				scheduleUpdate(() => { pending.cb.reject({ callbackID: messageObj.callbackID, status }); });
			}
		} else if (typeof messageObj.status === 'undefined') {
			this.ModalService.open('views/error.html', t('msg.wsUnknownJson'));
		} else {
			// a reply to a request that already timed out or failed: its caller has moved on
			console.warn('Ignoring a server reply for an unknown or expired request:', messageObj.callbackID);
		}
	}

	private failPending(type: string, message: string) {
		const pending = this.callbacks;
		this.callbacks = {};
		for (const callbackID of Object.keys(pending)) {
			clearTimeout(pending[callbackID].timer);
			pending[callbackID].cb.reject({ callbackID, status: { type, message } });
		}
	}

	private getCallbackId() {
		return this.UuidService.new();
	}

	private wsonopen(message) {
		this.connected = true;
		this.lastOpenedAt = Date.now();
		if (this.reconnecting) {
			// reconnectAttempt is reset once this connection has proven to last (wsonclose)
			this.reconnecting = false;
			eventBus.emit('connectionRestored');
		} else if (this.conPromise) {
			this.conPromise.resolve(message);
		}
		scheduleUpdate();
	}

	private wsonmessage(message) {
		try{
			var jsonMessage = JSON.parse(message.data);
		}catch(e){
			this.ModalService.open('views/error.html', t('msg.wsNonJson') + message.data + t('msg.wsParseErr') + e);
			return;
		}
		this.listener(jsonMessage);
	}

	private wsonerror(message) {
		console.error('WebSocket error', message);
		// before the first open: the connect attempt failed (a reconnect attempt ends in onclose)
		if (!this.reconnecting && this.conPromise && !this.connected) this.conPromise.reject(message);
		scheduleUpdate();
	}

	private wsonclose(event) {
		const wasConnected = this.connected;
		this.connected = false;
		this.failPending('ERROR:CONNECTION', t('msg.wsConnectionLost'));
		if (this.closingOnPurpose) {
			scheduleUpdate();
			return;
		}
		if (!wasConnected && !this.reconnecting) {
			// the first connect failed; initConnect's promise reports it (wsonerror)
			scheduleUpdate();
			return;
		}
		const code = event?.code;
		if (wasConnected) {
			if (Date.now() - this.lastOpenedAt < WebSocketHandlerService.REFUSED_WITHIN_MS) {
				this.quickDrops += 1;
			} else {
				this.quickDrops = 0;
				this.reconnectAttempt = 0;
			}
		}
		if (WebSocketHandlerService.FATAL_CLOSE_CODES.has(code) || this.quickDrops >= WebSocketHandlerService.MAX_QUICK_DROPS) {
			// the server will keep refusing (e.g. no longer signed in): stop, and let the user retry
			this.reconnecting = false;
			this.clearReconnectTimer();
			eventBus.emit('connectionLost', { code, reason: event?.reason, retrying: false });
			scheduleUpdate();
			return;
		}
		if (wasConnected) {
			eventBus.emit('connectionLost', { code, reason: event?.reason, retrying: true });
		}
		this.reconnecting = true;
		this.scheduleReconnect();
		scheduleUpdate();
	}

	private clearReconnectTimer() {
		if (this.reconnectTimer !== null) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
	}

	private scheduleReconnect() {
		this.clearReconnectTimer();
		const delays = WebSocketHandlerService.RECONNECT_DELAYS_MS;
		const delay = delays[Math.min(this.reconnectAttempt, delays.length - 1)];
		this.reconnectAttempt += 1;
		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = null;
			this.openSocket();
		}, delay);
	}

	private openSocket() {
		const ws = new WebSocket(this.url);
		this.ws = ws;
		// events of a socket that has since been replaced (closed on purpose, reconnected) are not ours
		ws.onopen = (e) => { if (ws === this.ws) this.wsonopen(e); };
		ws.onmessage = (e) => { if (ws === this.ws) this.wsonmessage(e); };
		ws.onerror = (e) => { if (ws === this.ws) this.wsonerror(e); };
		ws.onclose = (e) => { if (ws === this.ws) this.wsonclose(e); };
	}

	/** True while the connection is down and being re-established. */
	public isReconnecting() { return this.reconnecting; }

	/**
	 * Try to reconnect at once: after the user asks to, or when the browser
	 * comes back online. Also restarts a reconnect that gave up.
	 */
	public reconnectNow() {
		if (this.connected || this.closingOnPurpose || this.url === null) return;
		if (!this.reconnecting) {
			// only a connection that was lost is restarted here, never a first connect
			if (this.lastOpenedAt === 0) return;
			this.reconnecting = true;
			this.reconnectAttempt = 0;
			this.quickDrops = 0;
			eventBus.emit('connectionLost', { retrying: true });
		}
		if (this.ws && this.ws.readyState === WebSocket.CONNECTING) return;
		this.clearReconnectTimer();
		this.openSocket();
	}

	private sendRequest(request) {
		return new Promise((resolve, reject) => {
			if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
				reject({ status: { type: 'ERROR:CONNECTION', message: t('msg.wsNotConnected') } });
				return;
			}
			var callbackId = this.getCallbackId();
			request.callbackID = callbackId;
			const timeoutMs = this.ConfigProviderService.vals.main.serverTimeoutInterval;
			const timer = setTimeout(() => {
				if (!this.callbacks.hasOwnProperty(callbackId)) return;
				delete this.callbacks[callbackId];
				scheduleUpdate(() => {
					reject({
						callbackID: callbackId,
						status: {
							type: 'ERROR:TIMEOUT',
							message: 'Sent request of type: ' + request.type + ' timed out after ' + timeoutMs + 'ms!  Please check the server...'
						}
					});
				});
			}, timeoutMs);
			this.callbacks[callbackId] = { time: new Date(), timer, cb: { resolve, reject } };
			this.ws.send(JSON.stringify(request));
		});
	}

	public initConnect(url) {
		this.closingOnPurpose = false;
		this.reconnecting = false;
		this.reconnectAttempt = 0;
		this.lastOpenedAt = 0;
		this.quickDrops = 0;
		this.clearReconnectTimer();
		this.url = url;
		try{
			this.openSocket();
		}catch (err){
			return Promise.reject('A malformed websocket URL that does not start with ws:// or wss:// was provided.');
		}
		return new Promise((resolve, reject) => {
			this.conPromise = { resolve, reject };
		});
	};

	public isConnected() { return this.connected; };

	public closeConnect() {
		this.closingOnPurpose = true;
		this.reconnecting = false;
		this.clearReconnectTimer();
		this.connected = false;
		this.failPending('ERROR:CONNECTION', t('msg.wsNotConnected'));
		const ws = this.ws;
		this.ws = {} as any;
		if (ws && typeof ws.close === 'function' && ws.readyState !== WebSocket.CLOSED) {
			ws.close();
		}
	};

	public getProtocol() { return this.sendRequest({ type: 'GETPROTOCOL' }); };

	public getDoUserManagement() {
		const params = new URLSearchParams(window.location.search);
		const projectId = params.get("projectId");
		if (projectId && !/^[a-zA-Z0-9_-]+$/.test(projectId)) {
			console.error('Invalid projectId: must contain only alphanumeric, hyphen, or underscore characters');
			return;
		}
		return this.sendRequest({ type: 'GETDOUSERMANAGEMENT', data: { projectId } });
	};

	public logOnUser(name, pwd) { return this.sendRequest({ type: 'LOGONUSER', userName: name, pwd: pwd }); };
	public getDBconfigFile() { return this.sendRequest({ type: 'GETGLOBALDBCONFIG' }); };
	public getBundleList() { return this.sendRequest({ type: 'GETBUNDLELIST' }); };
	public getBundle(name, session) { return this.sendRequest({ type: 'GETBUNDLE', name: name, session: session }); };
	public saveBundle(bundleData) { return this.sendRequest({ type: 'SAVEBUNDLE', data: bundleData }); };
	public saveConfiguration(configData) { return this.sendRequest({ type: 'SAVEDBCONFIG', data: configData }); };
	/** Not part of the EMU-webApp protocol: the VISP annotation server names the signed-in user. */
	public whoAmI() { return this.sendRequest({ type: 'WHOAMI' }); };
	public disconnectWarning() { return this.sendRequest({ type: 'DISCONNECTWARNING' }); };
	public getDoEditDBConfig() { return this.sendRequest({ type: 'GETDOEDITDBCONFIG' }); };
	public editDBConfig(subtype, data) { return this.sendRequest({ type: 'EDITDBCONFIG', subtype: subtype, data: data }); };
}

export const webSocketHandlerService = new WebSocketHandlerService();
