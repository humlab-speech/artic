import { test, expect, type Page } from '@playwright/test';
import { openDemo } from './helpers';

// Symbol palette drawer in a real browser: push layout and canvas resize, focus retention,
// insertion, Praat and X-SAMPA conversion, legal-label mode.

const panel = '#artic-palette-panel';
const toggle = '#artic-palette-toggle';

/** Backing-store widths and whether each canvas has any painted pixel. */
async function canvases(page: Page) {
	return page.evaluate(() => {
		const read = (sel: string) => Array.from(document.querySelectorAll<HTMLCanvasElement>(sel)).map((c) => {
			const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
			let painted = false;
			for (let i = 3; i < d.length; i += 4 * 97) if (d[i]) { painted = true; break; }
			return { w: c.width, painted };
		});
		return {
			main: read('canvas.artic-timelineCanvasMain'),
			levels: read('canvas.artic-level-canvas'),
			preview: read('canvas.artic-preview-canvas'),
		};
	});
}

/** Wait until the signal canvases (oscillogram, spectrogram), levels and overview have drawn. */
async function waitPainted(page: Page) {
	await expect.poll(async () => {
		const c = await canvases(page);
		return c.main.filter((x) => x.painted).length >= 2 && [...c.levels, ...c.preview].every((x) => x.painted);
	}, { timeout: 15_000 }).toBe(true);
}

async function openEditor(page: Page) {
	const canvas = page.locator('canvas.artic-level-canvas-markup').first(); // Phonetic (SEGMENT)
	const box = (await canvas.boundingBox())!;
	for (let x = 0.3; x < 0.9; x += 0.05) {
		await page.mouse.dblclick(box.x + box.width * x, box.y + box.height / 2);
		if (await page.locator('textarea.artic-label-edit').count()) break;
	}
	const ta = page.locator('textarea.artic-label-edit');
	await expect(ta).toHaveCount(1);
	await expect(ta).toBeFocused();
	return ta;
}

test('drawer pushes the layout; oscillogram, spectrogram and levels resize and redraw', async ({ page }) => {
	await openDemo(page, 'light');
	await waitPainted(page);
	const dpr = await page.evaluate(() => window.devicePixelRatio);
	const before = await canvases(page);
	const win = () => page.locator('#mainWindow').evaluate((e) => e.getBoundingClientRect().width);
	const winBefore = await win();

	await page.click(toggle);
	await expect(page.locator(panel)).toBeVisible();
	await expect(page.locator(toggle)).toHaveAttribute('aria-pressed', 'true');
	const box = (await page.locator(panel).boundingBox())!;
	expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 0.5);
	expect(Math.abs(winBefore - (await win()) - box.width)).toBeLessThanOrEqual(1);

	const shrink = Math.round(box.width * dpr);
	await expect.poll(async () => (await canvases(page)).main.map((c) => c.w)).toEqual(before.main.map((c) => c.w - shrink));
	await expect.poll(async () => (await canvases(page)).levels.map((c) => c.w)).toEqual(before.levels.map((c) => c.w - shrink));
	// Every canvas that had content before is painted again at the new size (some SSFF main canvases are always empty)
	const paintedBefore = [...before.main, ...before.levels, ...before.preview].map((c) => c.painted);
	expect(paintedBefore.filter(Boolean).length).toBeGreaterThan(4);
	await expect.poll(async () => { const c = await canvases(page); return [...c.main, ...c.levels, ...c.preview].map((x) => x.painted); }).toEqual(paintedBefore);

	await page.click(`${panel} .sb-palette-close`);
	await expect(page.locator(panel)).toHaveCount(0);
	await expect.poll(async () => (await canvases(page)).main.map((c) => c.w)).toEqual(before.main.map((c) => c.w));
	await expect.poll(async () => (await canvases(page)).levels.map((c) => c.w)).toEqual(before.levels.map((c) => c.w));
	await expect.poll(async () => { const c = await canvases(page); return [...c.main, ...c.levels, ...c.preview].map((x) => x.painted); }).toEqual(paintedBefore);
});

test('keys insert at the caret and the label editor keeps focus', async ({ page }) => {
	await openDemo(page, 'light');
	await page.click(toggle);
	await expect(page.locator(`${panel} button.sb-palette-key`).first()).toBeDisabled();

	const ta = await openEditor(page);
	await expect(page.locator(`${panel} button.sb-palette-key`).first()).toBeEnabled();
	await ta.evaluate((e: HTMLTextAreaElement) => { e.value = 'ab'; e.setSelectionRange(1, 1); });
	await page.click(`${panel} button.sb-palette-key[data-symbol="ʃ"]`);
	await expect(ta).toBeFocused();
	await expect(ta).toHaveValue('aʃb');

	// Selection is replaced
	await ta.evaluate((e: HTMLTextAreaElement) => e.setSelectionRange(0, 3));
	await page.click(`${panel} button.sb-palette-key[data-symbol="ə"]`);
	await expect(ta).toHaveValue('ə');

	// Praat shortcut converts as typed
	await page.keyboard.type('\\sh');
	await expect(ta).toHaveValue('əʃ');

	// Tabs and the X-SAMPA switch do not take focus either
	await page.click('#artic-palette-tab-prosodic');
	await expect(ta).toBeFocused();
	await page.click(`${panel} [role=switch]`);
	await expect(page.locator(`${panel} [role=switch]`)).toHaveAttribute('aria-checked', 'true');
	await expect(ta).toBeFocused();
	await page.keyboard.type(' S ');
	await expect(ta).toHaveValue('əʃ ʃ ');

	await page.keyboard.press('Enter');
	await expect(page.locator('textarea.artic-label-edit')).toHaveCount(0);
});

test('toggling while editing keeps the editor on its segment, with its text and focus', async ({ page }) => {
	await openDemo(page, 'light');
	await waitPainted(page);
	const ta = await openEditor(page);
	await ta.evaluate((e: HTMLTextAreaElement) => { e.value = 'typed'; e.setSelectionRange(1, 3); });
	const level = page.locator('canvas.artic-level-canvas').first();
	// Editor left edge as a fraction of the level width: the segment start in the viewport
	const frac = async () => {
		const [t, l] = [(await page.locator('textarea.artic-label-edit').boundingBox())!, (await level.boundingBox())!];
		return { at: (t.x - l.x) / l.width, w: t.width / l.width };
	};
	const before = await frac();
	for (const _ of [0, 1]) {
		await page.click(toggle);
		await expect.poll(async () => Math.abs((await frac()).at - before.at)).toBeLessThan(0.01);
		expect(Math.abs((await frac()).w - before.w)).toBeLessThan(0.01);
		const now = page.locator('textarea.artic-label-edit');
		await expect(now).toHaveCount(1);
		await expect(now).toBeFocused();
		await expect(now).toHaveValue('typed');
		expect(await now.evaluate((e: HTMLTextAreaElement) => [e.selectionStart, e.selectionEnd])).toEqual([1, 3]);
	}
});

test('a level whose attribute has legalLabels shows a label picker', async ({ page }) => {
	await page.route('**/demoDBs/ae/ae_DBconfig.json', async (route) => {
		const res = await route.fetch();
		const cfg = await res.json();
		const phonetic = cfg.levelDefinitions.find((l: any) => l.name === 'Phonetic');
		phonetic.attributeDefinitions[0].legalLabels = ['V', 'm', 'ʃ'];
		await route.fulfill({ response: res, json: cfg });
	});
	await openDemo(page, 'light');
	await page.click(toggle);
	// The demo marks Phonetic on load: the picker shows at once, active only while editing
	const labels = page.locator(`${panel} button.sb-palette-label`);
	await expect(labels).toHaveText(['V', 'm', 'ʃ']);
	await expect(labels.first()).toBeDisabled();

	// Marking a level without legalLabels switches back to the keyboards
	const tone = page.locator('canvas.artic-level-canvas-markup').nth(1);
	const tb = (await tone.boundingBox())!;
	await page.mouse.click(tb.x + tb.width / 2, tb.y + tb.height / 2);
	await expect(page.locator('#artic-palette-tab-ipa')).toBeVisible();
	await expect(labels).toHaveCount(0);

	const ta = await openEditor(page);
	await expect(labels).toHaveText(['V', 'm', 'ʃ']);
	await expect(labels.first()).toBeEnabled();
	await expect(page.locator(`${panel} [role=tab]`)).toHaveCount(0);
	await expect(page.locator(`${panel} [role=switch]`)).toHaveCount(0);
	await labels.nth(2).click();
	await expect(ta).toHaveValue('ʃ');
	await expect(ta).toBeFocused();

	// Illegal typed text, then a legal label click: validation re-runs and Enter commits the label
	await page.keyboard.type('x');
	await expect(ta).toHaveClass(/is-invalid/);
	await labels.first().click();
	await expect(ta).toHaveValue('V');
	await expect(ta).not.toHaveClass(/is-invalid/);
	await page.keyboard.press('Enter');
	await expect(page.locator('textarea.artic-label-edit')).toHaveCount(0);
	await expect(page.locator('.artic-modal')).toHaveCount(0);
	await expect(await openEditor(page)).toHaveValue('V');
});

test('X-SAMPA converts only the typed word at the caret', async ({ page }) => {
	await openDemo(page, 'light');
	await page.click(toggle);
	await page.click(`${panel} [role=switch]`);
	const ta = await openEditor(page);
	// Existing label text and palette inserts are never rewritten
	await ta.evaluate((e: HTMLTextAreaElement) => { e.value = 'Mary'; e.setSelectionRange(4, 4); });
	await page.click('#artic-palette-tab-prosodic');
	await page.click(`${panel} button.sb-palette-key[data-symbol="H*"]`);
	await page.keyboard.type(' t_h');
	await page.keyboard.press('Enter');
	await expect(page.locator('textarea.artic-label-edit')).toHaveCount(0);
	await expect(await openEditor(page)).toHaveValue('MaryH* tʰ');
});
