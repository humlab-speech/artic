import { describe, it, expect } from 'vitest';
import { SsffParserService } from '../../../src/core/services/ssff-parser.service';

/**
 * The SSFF worker answers one request at a time, with no request id. Saving a
 * bundle converts all its SSFF tracks at once; before requests were queued, the
 * second took over the first's resolver and the save hung.
 */
function withFakeWorker() {
	const svc: any = new SsffParserService();
	svc.workerFailed = false;
	const told: any[] = [];
	svc.worker = {
		tell(msg: any) {
			told.push(msg);
			// replies arrive later, through whichever resolver is current then
			setTimeout(() => svc._resolve({ status: { type: 'SUCCESS' }, data: msg.jso ?? msg.ssffArr }), 5);
		},
	};
	return { svc, told };
}

describe('SsffParserService', () => {
	it('settles every one of several concurrent conversions, each with its own result', async () => {
		const { svc, told } = withFakeWorker();
		const results = await Promise.race([
			Promise.all([svc.asyncJso2ssff({ track: 'f0' }), svc.asyncJso2ssff({ track: 'fms' })]),
			new Promise((_, reject) => setTimeout(() => reject(new Error('a conversion never settled')), 500)),
		]);
		expect((results as any[]).map((r) => JSON.parse(r.data).track)).toEqual(['f0', 'fms']);
		expect(told).toHaveLength(2);
	});

	it('runs the next request after one that failed', async () => {
		const { svc } = withFakeWorker();
		svc.worker.tell = (msg: any) => setTimeout(() => (msg.jso.includes('bad') ? svc._reject({ status: { type: 'ERROR' } }) : svc._resolve({ status: { type: 'SUCCESS' }, data: msg.jso })), 5);
		const bad = svc.asyncJso2ssff({ track: 'bad' });
		const good = svc.asyncJso2ssff({ track: 'good' });
		await expect(bad).rejects.toMatchObject({ status: { type: 'ERROR' } });
		await expect(good).resolves.toMatchObject({ status: { type: 'SUCCESS' } });
	});
});
