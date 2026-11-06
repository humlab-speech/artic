<script lang="ts">
	import { getCanvasStyle } from '../../core/theme/canvas-style';
	const cs = getCanvasStyle;
	import { onMount, onDestroy } from 'svelte';
	import { getDataTick, invalidate } from '../stores/app-state.svelte';
	import {
		viewStateService,
		soundHandlerService,
		configProviderService,
		drawHelperService,
		fontScaleService,
		historyService,
		levelService,
	} from '../stores/services';
	import { safeGetItem } from '../../core/util/safe-storage';
	import LevelCanvasMarkup from './LevelCanvasMarkup.svelte';

	let { levelName, idx }: { levelName: string; idx: number } = $props();

	let canvas: HTMLCanvasElement;
	let ctx: CanvasRenderingContext2D;
	let levelDef: any = $state(undefined);
	let open = true;

	// --- helpers ---

	function isEmptyObj(o: any): boolean {
		return o == null || (typeof o === 'object' && Object.keys(o).length === 0);
	}

	function changeCurAttrDef(attrDefName: string, index: number) {
		const curAttrDef = viewStateService.getCurAttrDef(levelName);
		if (curAttrDef !== attrDefName) {
			viewStateService.setCurAttrDef(levelName, attrDefName, index);
			viewStateService.setEditing(false);
			levelService.deleteEditArea();
			invalidate();
		}
	}

	function getAttrDefBtnColor(attrDefName: string): string {
		const curAttrDef = viewStateService.getCurAttrDef(level.name);
		if (attrDefName === curAttrDef) {
			return 'background-color: var(--sb-interactive); border-color: var(--sb-interactive)';
		}
		return 'background-color: var(--sb-border-control)';
	}

	function drawLevelDetailsFor(level: any) {
		if (!ctx || isEmptyObj(level)) return;

		const fontFamily = cs().family.data;
		let labelFontFamily: string;
		if (
			typeof configProviderService.vals.perspectives[viewStateService.curPerspectiveIdx]?.levelCanvases?.labelFontFamily === 'undefined'
		) {
			labelFontFamily = cs().family.data;
		} else {
			labelFontFamily = configProviderService.vals.perspectives[viewStateService.curPerspectiveIdx].levelCanvases.labelFontFamily;
		}

		let levelCanvasesFontScalingFactor = Number(safeGetItem('levelCanvasesFontScalingFactor'));
		if (levelCanvasesFontScalingFactor === 0) {
			levelCanvasesFontScalingFactor = 100;
		}
		levelCanvasesFontScalingFactor = levelCanvasesFontScalingFactor / 100;

		const fontSize = cs().size.sm;
		let labelFontSize: number;
		if (
			typeof configProviderService.vals.perspectives[viewStateService.curPerspectiveIdx]?.levelCanvases?.fontPxSize === 'undefined'
		) {
			labelFontSize = cs().size.sm * levelCanvasesFontScalingFactor;
		} else {
			labelFontSize = configProviderService.vals.perspectives[viewStateService.curPerspectiveIdx].levelCanvases.labelFontPxSize * levelCanvasesFontScalingFactor;
		}

		const curAttrDef = viewStateService.getCurAttrDef(level.name);
		const isOpen = true; // in Svelte we default to open; Angular checked parent CSS height

		ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

		const sDist = viewStateService.getSampleDist(ctx.canvas.width);
		const scaleY = ctx.canvas.height / ctx.canvas.offsetHeight;

		// draw level name
		if (level.name === curAttrDef) {
			fontScaleService.drawUndistortedText(
				ctx, level.name, fontSize, fontFamily,
				4, ctx.canvas.height / 2,
				cs().color.accentText, true
			);
		} else {
			fontScaleService.drawUndistortedTextTwoLines(
				ctx, level.name + ':' + curAttrDef, '(' + level.type + ')',
				fontSize, fontFamily,
				4, ctx.canvas.height / 2 - fontSize * scaleY,
				cs().color.text, true
			);
		}

		// Width in canvas px of txt in the font it is drawn in. Never rely on the leftover ctx.font:
		// it differs between the first frame after a resize and later redraws.
		const textWidth = (txt: string, px: number, family: string) => {
			ctx.font = px + 'px ' + family;
			return ctx.measureText(txt).width * fontScaleService.scaleX;
		};

		if (level.type === 'SEGMENT') {
			ctx.fillStyle = cs().color.boundary;
			level.items.forEach((item: any) => {
				if (
					(item.sampleStart >= viewStateService.curViewPort.sS && item.sampleStart <= viewStateService.curViewPort.eS) ||
					(item.sampleStart + item.sampleDur > viewStateService.curViewPort.sS && item.sampleStart + item.sampleDur < viewStateService.curViewPort.eS) ||
					(item.sampleStart < viewStateService.curViewPort.sS && item.sampleStart + item.sampleDur > viewStateService.curViewPort.eS)
				) {
					let curLabVal: string | undefined;
					item.labels.forEach((lab: any) => {
						if (lab.name === curAttrDef) curLabVal = lab.value;
					});

					const posS = viewStateService.getPos(ctx.canvas.width, item.sampleStart);
					const posE = viewStateService.getPos(ctx.canvas.width, item.sampleStart + item.sampleDur + 1);

					// segment start
					ctx.fillStyle = cs().color.boundary;
					ctx.fillRect(posS, 0, 1, ctx.canvas.height / 2);

					// segment end
					ctx.fillStyle = cs().color.boundaryMuted;
					ctx.fillRect(posE, ctx.canvas.height / 2, 1, ctx.canvas.height);

					ctx.font = (fontSize - 2) + 'px ' + labelFontFamily;

					// label text
					if (curLabVal !== undefined && posE - posS > textWidth(curLabVal, labelFontSize - 2, labelFontFamily)) {
						fontScaleService.drawUndistortedText(
							ctx, curLabVal, labelFontSize - 2, labelFontFamily,
							posS + (posE - posS) / 2,
							(ctx.canvas.height / 2) - (fontSize - 2) + 2,
							cs().color.text, false
						);
					}

					// helper lines
					if (open && curLabVal !== undefined && curLabVal.length !== 0) {
						const labelCenter = posS + (posE - posS) / 2;

						let hlY = ctx.canvas.height / 4;
						ctx.strokeStyle = cs().color.boundary;
						ctx.lineWidth = 1;
						ctx.beginPath();
						ctx.moveTo(posS, hlY);
						ctx.lineTo(labelCenter, hlY);
						ctx.lineTo(labelCenter, hlY + 5);
						ctx.stroke();

						hlY = ctx.canvas.height / 4 * 3;
						ctx.strokeStyle = cs().color.boundaryMuted;
						ctx.beginPath();
						ctx.moveTo(posE, hlY);
						ctx.lineTo(labelCenter, hlY);
						ctx.lineTo(labelCenter, hlY - 5);
						ctx.stroke();
						ctx.lineWidth = 1;
					}

					if (open) {
						// sampleStart numbers
						if (posE - posS > textWidth(String(item.sampleStart), fontSize - 2, fontFamily) && isOpen) {
							fontScaleService.drawUndistortedText(
								ctx, item.sampleStart, fontSize - 2, fontFamily,
								posS + 3, (fontSize * scaleY) / 2,
								cs().color.textMuted, true
							);
						}

						// sampleDur numbers
						const durtext = 'dur: ' + item.sampleDur + ' ';
						if (posE - posS > textWidth(durtext, fontSize - 2, fontFamily) && isOpen) {
							fontScaleService.drawUndistortedText(
								ctx, durtext, fontSize - 2, fontFamily,
								posE - (ctx.measureText(durtext).width * fontScaleService.scaleX),
								ctx.canvas.height / 4 * 3 + (fontSize * scaleY) / 2,
								cs().color.textMuted, true
							);
						}
					}
				}
			});
		} else if (level.type === 'EVENT') {
			ctx.fillStyle = cs().color.boundary;
			level.items.forEach((item: any) => {
				if (item.samplePoint > viewStateService.curViewPort.sS && item.samplePoint < viewStateService.curViewPort.eS) {
					const perc = Math.round(viewStateService.getPos(ctx.canvas.width, item.samplePoint) + (sDist / 2));
					let curLabVal: string | undefined;
					item.labels.forEach((lab: any) => {
						if (lab.name === curAttrDef) curLabVal = lab.value;
					});

					ctx.fillStyle = cs().color.boundary;
					ctx.fillRect(perc, 0, 1, ctx.canvas.height / 2 - ctx.canvas.height / 5);
					ctx.fillRect(perc, ctx.canvas.height / 2 + ctx.canvas.height / 5, 1, ctx.canvas.height / 2 - ctx.canvas.height / 5);

					fontScaleService.drawUndistortedText(
						ctx, curLabVal, labelFontSize - 2, labelFontFamily,
						perc, (ctx.canvas.height / 2) - (fontSize - 2) + 2,
						cs().color.text, false
					);

					if (isOpen) {
						fontScaleService.drawUndistortedText(
							ctx, item.samplePoint, fontSize - 2, labelFontFamily,
							perc + 5, (fontSize * scaleY) / 2,
							cs().color.textMuted, true
						);
					}
				}
			});
		}
	}

	function drawLevelMarkup() {
		// Note: The markup is drawn by LevelCanvasMarkup child component.
		// This function is kept for cases where the parent needs to trigger markup redraws.
		// The child reacts to getTick() automatically.
	}

	function onMouseLeave() {
		viewStateService.setcurMouseItem(undefined, undefined, undefined);
		invalidate();
	}

	// --- resize handling ---
	let resizeObserver: ResizeObserver | undefined;

	function syncCanvasSize() {
		if (!canvas) return;
		const rect = canvas.getBoundingClientRect();
		const dpr = window.devicePixelRatio || 1;
		const w = Math.round(rect.width * dpr);
		const h = Math.round(rect.height * dpr);
		if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) {
			canvas.width = w;
			canvas.height = h;
		}
	}

	onMount(() => {
		ctx = canvas.getContext('2d')!;
		levelDef = configProviderService.getLevelDefinition(levelName);
		syncCanvasSize();

		resizeObserver = new ResizeObserver(() => {
			syncCanvasSize();
			const curLevel = levelService.getLevelDetails(levelName);
			if (curLevel && !isEmptyObj(curLevel)) {
				drawLevelDetailsFor(curLevel);
			}
		});
		resizeObserver.observe(canvas);
	});

	onDestroy(() => {
		resizeObserver?.disconnect();
	});

	// Change detection to avoid unnecessary redraws
	let prevTick = -1;
	let prevSS = -1;
	let prevES = -1;
	let prevCanvasW = -1;
	let prevCanvasH = -1;
	let prevAttrDef = '';
	let prevItemCount = -1;

	// reactive redraw
	$effect(() => {
		const tick = getDataTick();
		if (!canvas) return;
		if (!ctx) ctx = canvas.getContext('2d')!;
		const curLevel = levelService.getLevelDetails(levelName);
		if (!levelDef && curLevel?.name) {
			levelDef = configProviderService.getLevelDefinition(curLevel.name);
		}
		syncCanvasSize();

		const sS = viewStateService.curViewPort?.sS ?? -1;
		const eS = viewStateService.curViewPort?.eS ?? -1;
		const cw = canvas.width;
		const ch = canvas.height;
		const attrDef = viewStateService.getCurAttrDef(levelName) ?? '';
		const itemCount = curLevel?.items?.length ?? -1;

		if (tick !== prevTick || sS !== prevSS || eS !== prevES || cw !== prevCanvasW || ch !== prevCanvasH || attrDef !== prevAttrDef || itemCount !== prevItemCount) {
			prevTick = tick;
			prevSS = sS;
			prevES = eS;
			prevCanvasW = cw;
			prevCanvasH = ch;
			prevAttrDef = attrDef;
			prevItemCount = itemCount;
			if (curLevel && !isEmptyObj(curLevel)) {
				drawLevelDetailsFor(curLevel);
			}
		}
	});
</script>

<div class="artic-level" role="region" aria-label={levelName} onmouseleave={onMouseLeave}>
	<div class="artic-level-container">
		<canvas
			bind:this={canvas}
			class="artic-level-canvas"
		></canvas>
		<LevelCanvasMarkup {levelName} {idx} />
	</div>
</div>

{#if levelDef?.attributeDefinitions?.length > 1}
<div class="artic-canvasSelectors">
	<ul>
		{#each levelDef.attributeDefinitions as attrDef, i}
			<li>
				<button
					onclick={() => changeCurAttrDef(attrDef.name, i)}
					style={getAttrDefBtnColor(attrDef.name)}
					aria-label={attrDef.name}
				></button>
			</li>
		{/each}
	</ul>
</div>
{/if}

