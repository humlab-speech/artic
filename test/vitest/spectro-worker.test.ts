import { describe, it, expect } from 'vitest';
// @ts-ignore plain JS module
import { SpectroDrawingWorker } from '../../src/core/workers/spectro-drawing.worker.js';

// The worker body is a function of its global scope, so it can be driven without a Worker.
function load(): any {
	const g: any = {};
	SpectroDrawingWorker.prototype.workerInit(g);
	return g;
}

// Two columns of 8 bins, 8 image rows, pixelHeight < 1 (the branch without a NaN guard).
// Bins 3..7 land on rows 7..5; the others fall outside the image, as in the real renderer.
function render(paint: number[][], heatmap: boolean): number[] {
	const g = load();
	g.drawHeatMapColors = heatmap;
	g.pixelHeight = 0.5;
	g.imgWidth = 2;
	g.imgHeight = 8;
	g.N = 8;
	g.maxPsd = 1;
	g.transparency = 255;
	g.paint = paint;
	g.resultImgArr = new Uint8ClampedArray(2 * 8 * 4);
	for (let x = 0; x < paint.length; x++) g.drawVerticalLineOfSpectogram(x);
	return [...g.resultImgArr];
}

describe('spectrogram worker', () => {
	for (const heatmap of [true, false]) {
		it(`draws NaN spectrum values as silence (${heatmap ? 'heatmap' : 'greyscale'})`, () => {
			// NaN used to fall through the 0..1 clamp and make convertToHeatmap index colors[NaN]
			const bins = (v: number) => Array(8).fill(v);
			const nan = render([bins(NaN), bins(0)], heatmap);
			const silence = render([bins(0), bins(0)], heatmap);
			expect(silence.some((v) => v !== 0)).toBe(true); // the comparison must cover real pixels
			expect(nan).toEqual(silence);
		});
	}
});
