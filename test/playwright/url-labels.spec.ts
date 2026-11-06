import { test, expect } from '@playwright/test';
import { openUrlMode } from './helpers';

// Whether a label is drawn must not depend on how often the canvas was redrawn before.
// Level.svelte measured text with whatever ctx.font the previous frame left behind, so the
// narrow `i:` and `d` segments vanished in the settled frame in URL mode at 1440 px.
// The spy keeps, per canvas, the strings drawn since its last full clearRect (= last frame).
const spy = () => {
	const frames = new Map<HTMLCanvasElement, string[]>();
	(window as any).__frames = frames;
	const P = CanvasRenderingContext2D.prototype;
	const fillText = P.fillText, clearRect = P.clearRect;
	P.fillText = function (this: CanvasRenderingContext2D, t: string, ...a: [number, number, number?]) {
		const c = this.canvas;
		(frames.get(c) ?? frames.set(c, []).get(c)!).push(String(t));
		return fillText.call(this, t, ...a);
	};
	P.clearRect = function (this: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
		if (w >= this.canvas.width && h >= this.canvas.height) frames.set(this.canvas, []);
		return clearRect.call(this, x, y, w, h);
	};
};

test('URL mode draws the narrow Phonetic labels in the settled frame', async ({ page }) => {
	await page.addInitScript(spy);
	await openUrlMode(page, 'light');
	await page.waitForTimeout(3000); // canvases render after the loading overlay clears
	const drawn = await page.evaluate(() => {
		const frames: Map<HTMLCanvasElement, string[]> = (window as any).__frames;
		return [...frames.values()].find((t) => t.includes('Phonetic')) ?? [];
	});
	expect(drawn).toEqual(expect.arrayContaining(['i:', 'd']));
});

// getAttrDefBtnColor read an undefined `level`, which crashed the render of any level with
// several attribute definitions: in URL mode the Tone tier stayed an unsized, empty canvas.
test('URL mode draws the Tone tier', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await page.addInitScript(spy);
	await openUrlMode(page, 'light');
	await page.waitForTimeout(3000);
	const drawn = await page.evaluate(() => {
		const frames: Map<HTMLCanvasElement, string[]> = (window as any).__frames;
		return [...frames.values()].find((t) => t.includes('Tone')) ?? [];
	});
	expect(drawn).toEqual(expect.arrayContaining(['Tone', 'H*']));
	expect(errors.filter((m) => m.includes('level is not defined'))).toEqual([]);
});
