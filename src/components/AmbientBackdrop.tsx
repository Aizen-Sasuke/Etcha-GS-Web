import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../theme/ThemeProvider';
import { rgba } from '../theme/contrast';
import { AIZEN_PACK_ASSETS } from '../theme/packAssets';
import { WebGLMaterialCanvas } from './WebGLMaterialCanvas';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { shouldAnimateEffect } from '../utils/motion';

export interface BackdropLoopDeps {
  shouldAnimate: boolean;
  paused: boolean;
  initialVisible?: boolean;
  initialInViewport?: boolean;
  frameIntervalMs: number;
  drawFrame: (timeMs: number) => void;
  scheduleRaf?: (cb: (timeMs: number) => void) => number;
  cancelRaf?: (id: number) => void;
}

export interface BackdropLoopController {
  start: () => void;
  setPaused: (nextPaused: boolean) => void;
  setVisible: (nextVisible: boolean) => void;
  setInViewport: (nextInViewport: boolean) => void;
  dispose: () => void;
  getPendingFrameId: () => number;
}

export function createBackdropLoopController({
  shouldAnimate,
  paused: initialPaused,
  initialVisible = true,
  initialInViewport = true,
  frameIntervalMs,
  drawFrame,
  scheduleRaf = (cb) => requestAnimationFrame(cb),
  cancelRaf = (id) => cancelAnimationFrame(id),
}: BackdropLoopDeps): BackdropLoopController {
  let paused = initialPaused;
  let isVisible = initialVisible;
  let isInViewport = initialInViewport;
  let disposed = false;
  let animId = 0;
  let lastRenderTime = 0;

  const shouldRun = () =>
    !disposed && shouldAnimate && !paused && isVisible && isInViewport;

  const cancelPending = () => {
    if (animId !== 0) {
      cancelRaf(animId);
      animId = 0;
    }
  };

  const scheduleNext = () => {
    if (!shouldRun() || animId !== 0) return;
    animId = scheduleRaf(onFrame);
  };

  const onFrame = (timeMs: number) => {
    animId = 0;
    if (!shouldRun()) return;
    if (lastRenderTime === 0 || timeMs - lastRenderTime >= frameIntervalMs * 0.88) {
      lastRenderTime = timeMs;
      drawFrame(timeMs);
    }
    scheduleNext();
  };

  const sync = () => {
    if (shouldRun()) {
      if (animId === 0) {
        lastRenderTime = 0;
        scheduleNext();
      }
    } else {
      cancelPending();
    }
  };

  return {
    start: () => {
      if (disposed) return;
      if (shouldRun()) {
        scheduleNext();
      } else {
        drawFrame(0);
      }
    },
    setPaused: (nextPaused: boolean) => {
      paused = nextPaused;
      sync();
    },
    setVisible: (nextVisible: boolean) => {
      isVisible = nextVisible;
      sync();
    },
    setInViewport: (nextInViewport: boolean) => {
      isInViewport = nextInViewport;
      sync();
    },
    dispose: () => {
      disposed = true;
      cancelPending();
    },
    getPendingFrameId: () => animId,
  };
}

function createRadialGlowSprite(
  stops: Array<[number, string]>,
  cxRatio = 0.5,
  cyRatio = 0.5
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d');
  if (!octx) return null;
  const cx = size * cxRatio;
  const cy = size * cyRatio;
  const grad = octx.createRadialGradient(cx, cy, 0, size * 0.5, size * 0.5, size * 0.5);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  octx.fillStyle = grad;
  octx.fillRect(0, 0, size, size);
  return off;
}

const HOLO_RGB: ReadonlyArray<string> = [
  '103, 232, 249',
  '216, 180, 254',
  '249, 168, 212',
];

interface AmbientBackdropProps {
  ambientMotionEnabled: boolean;
  scoped?: boolean;
  paused?: boolean;
}

export const AmbientBackdrop: React.FC<AmbientBackdropProps> = React.memo(({
  ambientMotionEnabled,
  scoped = false,
  paused = false,
}) => {
  const {
    theme,
    frameIntervalMs,
    ambientStart,
    ambientEnd,
    ambientHighlight,
    ambientTertiary,
  } = useTheme();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const flashRef = useRef<number>(0);
  const prefersReduced = usePrefersReducedMotion();
  const [isPageVisible, setIsPageVisible] = useState<boolean>(() =>
    typeof document !== 'undefined' ? !document.hidden : true
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setIsPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const effect = theme.effect ?? 'none';
  const isAizenTouch = theme.category === 'aizens_touch';
  const packAsset = AIZEN_PACK_ASSETS[theme.id];

  const shouldAnimate = (ambientMotionEnabled || isAizenTouch) && !prefersReduced;
  const driftActive = shouldAnimateEffect({
    ambientMotionEnabled,
    isAizenTouch,
    prefersReduced,
    paused,
    isVisible: isPageVisible,
    isInViewport: true,
  });
  const useWebGL = theme.isGlass || isAizenTouch || effect !== 'none';

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || effect === 'none') {
      flashRef.current = 0;
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let auroraGrads: Array<CanvasGradient | null> = [null, null, null];
    let obsidianBaseGlow: CanvasGradient | null = null;
    let heatBeamGrad: CanvasGradient | null = null;

    const rebuildSizeCaches = () => {
      if (height <= 0) return;
      if (effect === 'aurora_plasma') {
        auroraGrads = [0, 1, 2].map((i) => {
          const yBase = height * (0.24 + i * 0.22);
          const col = i % 2 === 0 ? ambientHighlight : ambientTertiary;
          const g = ctx.createLinearGradient(0, yBase - 60, 0, yBase + 160);
          g.addColorStop(0, rgba(col, 0.16));
          g.addColorStop(1, rgba(col, 0));
          return g;
        });
      }
      if (effect === 'obsidian_embers') {
        const g = ctx.createLinearGradient(0, height * 0.58, 0, height);
        g.addColorStop(0, 'rgba(249, 115, 22, 0)');
        g.addColorStop(1, 'rgba(234, 88, 12, 0.22)');
        obsidianBaseGlow = g;
      }
      if (effect === 'heat_melt') {
        const g = ctx.createLinearGradient(0, 0, 160, height * 0.85);
        g.addColorStop(0, 'rgba(251, 191, 36, 0.22)');
        g.addColorStop(1, 'rgba(245, 158, 11, 0)');
        heatBeamGrad = g;
      }
    };

    const resize = () => {
      const parent = canvas.parentElement;
      const dpr = scoped ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      width = scoped && parent ? parent.clientWidth : window.innerWidth;
      height = scoped && parent ? parent.clientHeight : window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      rebuildSizeCaches();
    };
    resize();

    const ro =
      scoped && canvas.parentElement && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(resize)
        : null;
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement);
    window.addEventListener('resize', resize);

    const compactViewport = !scoped && width > 0 && width < 640;
    const particleCount = scoped ? 18 : compactViewport ? 22 : 34;
    const rainCount = scoped ? 44 : compactViewport ? 56 : 92;

    const isFrostIce = theme.materialVariant === 'frost_ice';
    const frostDendriteColors = [
      rgba(ambientHighlight, theme.isDark ? 0.42 : 0.52),
      rgba(ambientTertiary, theme.isDark ? 0.42 : 0.52),
    ];
    const frostDiamondAlpha = theme.isDark ? 0.34 : isFrostIce ? 0.45 : 0.32;
    const frostDiamondColors = [
      rgba(ambientHighlight, frostDiamondAlpha),
      rgba(ambientTertiary, frostDiamondAlpha),
    ];
    const emberStrokeColors = [
      rgba(ambientHighlight, 0.48),
      rgba(ambientTertiary, 0.48),
    ];
    const magmaZeroColors = [rgba(ambientHighlight, 0), rgba(ambientTertiary, 0)];
    const magmaSprites =
      effect === 'volcano_magma' || effect === 'obsidian_embers'
        ? [ambientHighlight, ambientTertiary].map((col) =>
            createRadialGlowSprite([
              [0, rgba(col, effect === 'obsidian_embers' ? 0.7 : 0.42)],
              [1, rgba(col, 0)],
            ])
          )
        : null;
    const heatSprites =
      effect === 'heat_melt'
        ? [
            createRadialGlowSprite([
              [0, 'rgba(245, 158, 11, 0.36)'],
              [1, 'rgba(251, 191, 36, 0)'],
            ]),
            createRadialGlowSprite([
              [0, 'rgba(251, 146, 60, 0.28)'],
              [1, 'rgba(251, 191, 36, 0)'],
            ]),
          ]
        : null;
    const mercurySprite =
      effect === 'liquid_mercury'
        ? createRadialGlowSprite(
            [
              [0, 'rgba(255, 255, 255, 0.46)'],
              [0.5, 'rgba(148, 163, 184, 0.2)'],
              [1, 'rgba(148, 163, 184, 0)'],
            ],
            0.44,
            0.44
          )
        : null;
    const bioSprites =
      effect === 'bioluminescent'
        ? [
            createRadialGlowSprite([
              [0, 'rgba(45, 212, 191, 0.65)'],
              [1, 'rgba(45, 212, 191, 0)'],
            ]),
            createRadialGlowSprite([
              [0, 'rgba(56, 189, 248, 0.55)'],
              [1, 'rgba(45, 212, 191, 0)'],
            ]),
          ]
        : null;
    const prismColors = [rgba(ambientHighlight, 0.24), rgba(ambientTertiary, 0.24)];
    const prismZeroColors = [rgba(ambientHighlight, 0), rgba(ambientTertiary, 0)];
    let lastStormFlash = '';

    const particles = Array.from({ length: particleCount }, (_, i) => ({
      x: ((i * 97 + 13) % 100) / 100,
      y: ((i * 53 + 7) % 100) / 100,
      r: 2.6 + (i % 5) * 1.3,
      speed: 0.12 + (i % 7) * 0.045,
      phase: i * 0.85,
    }));

    const raindrops = Array.from({ length: rainCount }, (_, i) => ({
      x: ((i * 73 + 19) % 1000) / 1000,
      y: ((i * 137 + 31) % 1000) / 1000,
      len: 13 + (i % 6) * 5,
      speed: 440 + (i % 8) * 65,
      alpha: 0.18 + (i % 5) * 0.07,
      width: i % 4 === 0 ? 1.4 : 0.9,
    }));

    const petals = Array.from({ length: scoped ? 16 : 28 }, (_, i) => ({
      x: ((i * 89 + 11) % 1000) / 1000,
      y: ((i * 151 + 23) % 1000) / 1000,
      size: 4.5 + (i % 4) * 1.8,
      speedY: 26 + (i % 6) * 7,
      speedX: 18 + (i % 5) * 5,
      phase: i * 1.13,
      spin: 0.9 + (i % 4) * 0.35,
      tone: i % 3,
    }));

    let nextLightningSec = scoped ? 1.1 : 1.6;
    let lightningStartSec = -10;
    let lightningXRatio = 0.62;
    let lightningSeed = 1;

    const buildBoltSegments = (
      startX: number,
      startY: number,
      maxH: number,
      seed: number
    ) => {
      const main: Array<{ x: number; y: number }> = [{ x: startX, y: startY }];
      const branches: Array<Array<{ x: number; y: number }>> = [];
      let cx = startX;
      let cy = startY;
      const steps = 11;
      for (let i = 1; i <= steps; i++) {
        const pseudo = Math.sin(seed * 91.7 + i * 37.3);
        cx += pseudo * (scoped ? 14 : 26);
        cy += (maxH / steps) * (0.85 + Math.abs(Math.cos(seed + i)) * 0.3);
        main.push({ x: cx, y: cy });
        if (i >= 2 && i <= 7 && i % 2 === 0) {
          const branch: Array<{ x: number; y: number }> = [{ x: cx, y: cy }];
          let bx = cx;
          let by = cy;
          const dir = pseudo >= 0 ? 1 : -1;
          for (let b = 0; b < 3; b++) {
            bx += dir * (12 + ((b * 11 + i * 7) % 12));
            by += 14 + ((b * 9 + seed) % 12);
            branch.push({ x: bx, y: by });
          }
          branches.push(branch);
        }
      }
      return { main, branches };
    };

    const flashTargetEl = () => {
      if (scoped) {
        return rootRef.current?.closest('[data-theme-scope="preview"]') as HTMLElement | null;
      }
      return document.documentElement;
    };

    let spriteImg: HTMLImageElement | null = null;
    if (packAsset?.iconSvg) {
      const img = new Image();
      img.src = packAsset.iconSvg;
      img.onload = () => {
        spriteImg = img;
      };
    }

    const drawFrame = (timeMs: number) => {
      const t = timeMs * 0.001;
      ctx.clearRect(0, 0, width, height);

      if (effect === 'aurora_plasma') {
        for (let i = 0; i < 3; i++) {
          const yBase = height * (0.24 + i * 0.22);
          ctx.beginPath();
          ctx.moveTo(0, yBase);
          for (let x = 0; x <= width; x += 32) {
            const wave =
              Math.sin(x * 0.004 + t * (0.5 + i * 0.15) + i) * 44 +
              Math.cos(x * 0.008 - t * 0.35) * 22;
            ctx.lineTo(x, yBase + wave);
          }
          ctx.lineTo(width, height);
          ctx.lineTo(0, height);
          ctx.closePath();
          const grad = auroraGrads[i];
          if (grad) {
            ctx.fillStyle = grad;
            ctx.fill();
          }
        }
      } else if (effect === 'frozen_liquid') {
        particles.forEach((p, idx) => {
          const px =
            (p.x * width + Math.sin(t * p.speed + p.phase) * 24 + width) % width;
          const py = ((p.y * height + t * p.speed * 18) % (height + 40)) - 20;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(t * 0.18 + p.phase);
          if (spriteImg && idx % 5 === 0) {
            ctx.globalAlpha = theme.isDark ? 0.3 : 0.4;
            const sz = p.r * 4.5;
            ctx.drawImage(spriteImg, -sz / 2, -sz / 2, sz, sz);
          } else if (isFrostIce && idx % 2 === 0) {
            // 6-spoke faceted frost dendrite
            ctx.strokeStyle = frostDendriteColors[idx % 4 === 0 ? 0 : 1];
            ctx.lineWidth = 1.25;
            const s = p.r * 2.6;
            for (let arm = 0; arm < 3; arm++) {
              if (arm > 0) ctx.rotate(Math.PI / 3);
              ctx.beginPath();
              ctx.moveTo(0, -s);
              ctx.lineTo(0, s);
              ctx.moveTo(-s * 0.28, -s * 0.52);
              ctx.lineTo(0, -s * 0.72);
              ctx.lineTo(s * 0.28, -s * 0.52);
              ctx.moveTo(-s * 0.28, s * 0.52);
              ctx.lineTo(0, s * 0.72);
              ctx.lineTo(s * 0.28, s * 0.52);
              ctx.stroke();
            }
          } else {
            ctx.strokeStyle = frostDiamondColors[idx % 2];
            ctx.lineWidth = isFrostIce ? 1.35 : 1.2;
            const s = p.r * (isFrostIce ? 2.5 : 2.2);
            ctx.beginPath();
            ctx.moveTo(0, -s);
            ctx.lineTo(s * 0.85, 0);
            ctx.lineTo(0, s);
            ctx.lineTo(-s * 0.85, 0);
            ctx.closePath();
            ctx.stroke();
          }
          ctx.restore();
        });
      } else if (effect === 'volcano_magma' || effect === 'obsidian_embers') {
        const isObsidian = effect === 'obsidian_embers';
        if (isObsidian && obsidianBaseGlow) {
          ctx.fillStyle = obsidianBaseGlow;
          ctx.fillRect(0, height * 0.58, width, height * 0.42);
        }
        particles.forEach((p, idx) => {
          const px =
            (p.x * width + Math.sin(t * 0.7 + p.phase) * 32 + width) % width;
          const py =
            height -
            ((p.y * height + t * p.speed * (isObsidian ? 60 : 42)) %
              (height + 40)) +
            20;
          const radius = isObsidian ? p.r * 2.5 : p.r * 3.5;
          const colorIdx = idx % 2;
          if (isObsidian && idx % 3 === 0) {
            ctx.strokeStyle = emberStrokeColors[colorIdx];
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px + Math.cos(t * 0.8 + p.phase) * 3, py + p.r * 3.4);
            ctx.stroke();
          }
          const sprite = magmaSprites?.[colorIdx];
          if (sprite) {
            ctx.drawImage(sprite, px - radius, py - radius, radius * 2, radius * 2);
          } else {
            const col = colorIdx === 0 ? ambientHighlight : ambientTertiary;
            const grad = ctx.createRadialGradient(px, py, 0, px, py, radius);
            grad.addColorStop(0, rgba(col, isObsidian ? 0.7 : 0.42));
            grad.addColorStop(1, magmaZeroColors[colorIdx]);
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(px, py, radius, 0, Math.PI * 2);
            ctx.fill();
          }
        });
      } else if (effect === 'cosmic_prism') {
        for (let i = 0; i < 4; i++) {
          const cx = width * (0.2 + i * 0.22) + Math.sin(t * 0.3 + i) * 36;
          const cy =
            height * (0.28 + (i % 2) * 0.32) + Math.cos(t * 0.25 + i) * 32;
          const rad = Math.min(width, height) * (0.24 + (i % 2) * 0.08);
          const colorIdx = i % 2;
          const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
          grad.addColorStop(0, prismColors[colorIdx]);
          grad.addColorStop(1, prismZeroColors[colorIdx]);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (effect === 'rain_lightning') {
        if (shouldAnimate && !paused && t >= nextLightningSec) {
          lightningStartSec = t;
          lightningSeed = Math.floor(t * 13) + 1;
          lightningXRatio = 0.2 + ((lightningSeed * 37) % 60) / 100;
          nextLightningSec = t + (scoped ? 3.8 : 4.8) + ((lightningSeed * 19) % 34) / 10;
        }

        const elapsedBolt = t - lightningStartSec;
        let flashIntensity = 0;
        if (shouldAnimate && !paused && elapsedBolt >= 0 && elapsedBolt < 0.44) {
          if (elapsedBolt < 0.09) {
            flashIntensity = 0.94;
          } else if (elapsedBolt < 0.16) {
            flashIntensity = 0.24;
          } else if (elapsedBolt < 0.26) {
            flashIntensity = 0.78;
          } else {
            flashIntensity = Math.max(0, 0.78 * (1 - (elapsedBolt - 0.26) / 0.18));
          }
        }
        flashRef.current = flashIntensity;

        const nextFlash = flashIntensity > 0.01 ? flashIntensity.toFixed(2) : '0';
        if (nextFlash !== lastStormFlash) {
          lastStormFlash = nextFlash;
          const targetEl = flashTargetEl();
          if (targetEl) {
            targetEl.style.setProperty('--storm-flash', nextFlash);
          }
        }

        if (flashIntensity > 0) {
          const cloudFlash = ctx.createRadialGradient(
            width * lightningXRatio,
            height * 0.1,
            8,
            width * lightningXRatio,
            height * 0.35,
            Math.max(width, height) * 0.75
          );
          cloudFlash.addColorStop(0, `rgba(224, 242, 254, ${0.46 * flashIntensity})`);
          cloudFlash.addColorStop(0.5, `rgba(147, 197, 253, ${0.22 * flashIntensity})`);
          cloudFlash.addColorStop(1, 'rgba(15, 23, 42, 0)');
          ctx.fillStyle = cloudFlash;
          ctx.fillRect(0, 0, width, height);

          const { main, branches } = buildBoltSegments(
            width * lightningXRatio,
            0,
            height * 0.58,
            lightningSeed
          );
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.shadowColor = 'rgba(125, 211, 252, 0.95)';
          ctx.shadowBlur = 18;
          ctx.strokeStyle = `rgba(240, 249, 255, ${0.95 * flashIntensity})`;
          ctx.lineWidth = scoped ? 2.0 : 2.5;
          ctx.beginPath();
          main.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          });
          ctx.stroke();

          ctx.lineWidth = 1.2;
          ctx.strokeStyle = `rgba(186, 230, 253, ${0.75 * flashIntensity})`;
          branches.forEach((br) => {
            ctx.beginPath();
            br.forEach((pt, idx) => {
              if (idx === 0) ctx.moveTo(pt.x, pt.y);
              else ctx.lineTo(pt.x, pt.y);
            });
            ctx.stroke();
          });
          ctx.restore();
        }

        const windDx = -0.22;
        ctx.save();
        ctx.lineCap = 'round';
        raindrops.forEach((d, idx) => {
          const depthScale = idx % 3 === 0 ? 1.25 : 0.78;
          const py = ((d.y * height + t * d.speed * depthScale) % (height + 40)) - 20;
          const px =
            ((d.x * width + t * d.speed * depthScale * windDx) % width + width) % width;
          ctx.strokeStyle = `rgba(191, 219, 254, ${
            d.alpha * (idx % 3 === 0 ? 1.2 : 0.72) + flashIntensity * 0.3
          })`;
          ctx.lineWidth = d.width * (idx % 3 === 0 ? 1.15 : 0.85);
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + d.len * depthScale * windDx, py + d.len * depthScale);
          ctx.stroke();

          if (idx % 5 === 0 && py > height - 22) {
            const splashR = ((py - (height - 22)) / 22) * 7;
            ctx.strokeStyle = `rgba(186, 230, 253, ${0.28 * (1 - splashR / 7)})`;
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.arc(px, height - 3, splashR, Math.PI, 0);
            ctx.stroke();
          }
        });
        ctx.restore();
      } else if (effect === 'heat_melt') {
        ctx.save();
        if (heatBeamGrad) {
          ctx.fillStyle = heatBeamGrad;
          for (let i = 0; i < 3; i++) {
            const xStart = width * (0.12 + i * 0.34) + Math.sin(t * 0.25 + i) * 35;
            ctx.save();
            ctx.translate(xStart, 0);
            ctx.beginPath();
            ctx.moveTo(-50, 0);
            ctx.lineTo(90, 0);
            ctx.lineTo(240, height);
            ctx.lineTo(40, height);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        }
        const count = scoped ? 14 : 24;
        for (let idx = 0; idx < count && idx < particles.length; idx++) {
          const p = particles[idx];
          const px =
            (p.x * width + Math.sin(t * 0.55 + p.phase) * 26 + width) % width;
          const py = height - ((p.y * height + t * p.speed * 26) % (height + 40)) + 20;
          const rad = p.r * 3.8;
          const sprite = heatSprites?.[idx % 2];
          if (sprite) {
            ctx.drawImage(sprite, px - rad, py - rad, rad * 2, rad * 2);
          } else {
            const grad = ctx.createRadialGradient(px, py, 0, px, py, rad);
            grad.addColorStop(
              0,
              idx % 2 === 0 ? 'rgba(245, 158, 11, 0.36)' : 'rgba(251, 146, 60, 0.28)'
            );
            grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(px, py, rad, 0, Math.PI * 2);
            ctx.fill();
          }

          if (idx % 3 === 0) {
            ctx.strokeStyle = 'rgba(254, 243, 199, 0.45)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.arc(px, py, rad * 0.52, Math.PI * 1.1, Math.PI * 1.75);
            ctx.stroke();
          }
        }
        ctx.restore();
      } else if (effect === 'apocalyptic_ash') {
        particles.forEach((p, idx) => {
          const px =
            ((p.x * width + t * p.speed * 22 + Math.sin(t * 0.8 + p.phase) * 18) %
              width +
              width) %
            width;
          const py =
            ((p.y * height + Math.cos(t * 0.5 + p.phase) * 28 + t * 8) %
              (height + 20)) -
            10;
          ctx.fillStyle =
            idx % 3 === 0
              ? 'rgba(163, 230, 53, 0.52)'
              : 'rgba(168, 162, 158, 0.38)';
          ctx.beginPath();
          ctx.arc(px, py, idx % 3 === 0 ? 2.3 : 1.5, 0, Math.PI * 2);
          ctx.fill();
        });
      } else if (effect === 'liquid_mercury') {
        for (let idx = 0; idx < 14 && idx < particles.length; idx++) {
          const p = particles[idx];
          const px = (p.x * width + Math.sin(t * 0.35 + p.phase) * 32 + width) % width;
          const py = (p.y * height + Math.cos(t * 0.28 + p.phase) * 24 + height) % height;
          const rad = p.r * 3.0;
          if (mercurySprite) {
            ctx.drawImage(mercurySprite, px - rad, py - rad, rad * 2, rad * 2);
          } else {
            const grad = ctx.createRadialGradient(px - 2, py - 2, 0, px, py, rad);
            grad.addColorStop(0, 'rgba(255, 255, 255, 0.46)');
            grad.addColorStop(0.5, 'rgba(148, 163, 184, 0.2)');
            grad.addColorStop(1, 'rgba(148, 163, 184, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(px, py, rad, 0, Math.PI * 2);
            ctx.fill();
          }

          if (idx % 2 === 0) {
            ctx.strokeStyle = 'rgba(248, 250, 252, 0.42)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.arc(px, py, rad * 0.62, Math.PI * 1.15, Math.PI * 1.82);
            ctx.stroke();
          }
        }
      } else if (effect === 'bioluminescent') {
        particles.forEach((p, idx) => {
          const pulse = 0.55 + 0.45 * Math.sin(t * 1.4 + p.phase);
          const px =
            (p.x * width + Math.sin(t * 0.45 + p.phase) * 30 + width) % width;
          const py =
            height - ((p.y * height + t * p.speed * 20) % (height + 40)) + 20;
          const r = p.r * 2.8;
          const sprite = bioSprites?.[idx % 2];
          if (sprite) {
            ctx.globalAlpha = pulse;
            ctx.drawImage(sprite, px - r, py - r, r * 2, r * 2);
            ctx.globalAlpha = 1;
          } else {
            const glow = ctx.createRadialGradient(px, py, 0, px, py, r);
            glow.addColorStop(
              0,
              idx % 2 === 0
                ? `rgba(45, 212, 191, ${0.65 * pulse})`
                : `rgba(56, 189, 248, ${0.55 * pulse})`
            );
            glow.addColorStop(1, 'rgba(45, 212, 191, 0)');
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fill();
          }

          if (idx % 5 === 0) {
            const echoPhase = (t * 0.45 + p.phase) % 1;
            const echoR = r * (0.8 + echoPhase * 2.2);
            ctx.strokeStyle = `rgba(153, 246, 228, ${0.26 * (1 - echoPhase)})`;
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.arc(px, py, echoR, 0, Math.PI * 2);
            ctx.stroke();
          }
        });
      } else if (effect === 'sakura_petals') {
        petals.forEach((pt) => {
          const px =
            ((pt.x * width + t * pt.speedX + Math.sin(t * 1.1 + pt.phase) * 26) %
              (width + 40)) -
            20;
          const py =
            ((pt.y * height + t * pt.speedY) % (height + 40)) - 20;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(t * pt.spin + pt.phase);
          ctx.scale(1, 0.55 + 0.35 * Math.sin(t * 2 + pt.phase));
          ctx.fillStyle =
            pt.tone === 0
              ? 'rgba(251, 207, 232, 0.72)'
              : pt.tone === 1
              ? 'rgba(244, 114, 182, 0.56)'
              : 'rgba(249, 168, 212, 0.64)';
          const s = pt.size;
          ctx.beginPath();
          ctx.moveTo(0, s * 0.75);
          ctx.bezierCurveTo(-s * 0.95, s * 0.25, -s * 0.75, -s * 0.85, -s * 0.22, -s * 0.65);
          ctx.lineTo(0, -s * 0.35);
          ctx.lineTo(s * 0.22, -s * 0.65);
          ctx.bezierCurveTo(s * 0.75, -s * 0.85, s * 0.95, s * 0.25, 0, s * 0.75);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        });
      } else if (effect === 'holo_beams') {
        for (let idx = 0; idx < 14 && idx < particles.length; idx++) {
          const p = particles[idx];
          const twinkle = 0.25 + 0.75 * Math.abs(Math.sin(t * 1.3 + p.phase));
          const px = (p.x * width + Math.sin(t * 0.2 + p.phase) * 16 + width) % width;
          const py = (p.y * height + Math.cos(t * 0.2 + p.phase) * 16 + height) % height;
          const s = 5 + (idx % 3) * 2.2;
          const inner = s * 0.24;
          ctx.fillStyle = `rgba(${HOLO_RGB[idx % 3]}, ${0.52 * twinkle})`;
          ctx.beginPath();
          ctx.moveTo(px, py - s);
          ctx.lineTo(px + inner, py - inner);
          ctx.lineTo(px + s, py);
          ctx.lineTo(px + inner, py + inner);
          ctx.lineTo(px, py + s);
          ctx.lineTo(px - inner, py + inner);
          ctx.lineTo(px - s, py);
          ctx.lineTo(px - inner, py - inner);
          ctx.closePath();
          ctx.fill();
        }
      }
    };

    const loop = createBackdropLoopController({
      shouldAnimate,
      paused,
      initialVisible: typeof document !== 'undefined' ? !document.hidden : true,
      initialInViewport: true,
      frameIntervalMs,
      drawFrame,
    });

    const handleVisibilityChange = () => {
      loop.setVisible(typeof document !== 'undefined' ? !document.hidden : true);
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    let io: IntersectionObserver | null = null;
    if (scoped && typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(
        (entries) => {
          loop.setInViewport(entries.some((entry) => entry.isIntersecting));
        },
        { threshold: 0.01 }
      );
      io.observe(canvas);
    }

    loop.start();

    return () => {
      loop.dispose();
      if (ro) ro.disconnect();
      if (io) io.disconnect();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      window.removeEventListener('resize', resize);
      flashRef.current = 0;
      const targetEl = flashTargetEl();
      if (targetEl) {
        targetEl.style.setProperty('--storm-flash', '0');
      }
    };
  }, [
    effect,
    shouldAnimate,
    paused,
    scoped,
    frameIntervalMs,
    packAsset?.iconSvg,
    ambientHighlight,
    ambientTertiary,
    theme.isDark,
    theme.materialVariant,
  ]);

  const rootStyle = useMemo(
    () => ({
      background: `linear-gradient(145deg, ${ambientStart} 0%, ${ambientEnd} 100%)`,
    }),
    [ambientStart, ambientEnd]
  );

  const meshStyle = useMemo(
    () => ({
      backgroundImage: `
            radial-gradient(circle at 16% 18%, ${rgba(
              ambientHighlight,
              useWebGL ? 0.14 : theme.isGlass ? 0.26 : 0.11
            )} 0%, transparent 46%),
            radial-gradient(circle at 84% 22%, ${rgba(
              ambientTertiary,
              useWebGL ? 0.16 : theme.isGlass ? 0.28 : 0.16
            )} 0%, transparent 48%),
            radial-gradient(circle at 52% 86%, ${rgba(
              ambientHighlight,
              useWebGL ? 0.1 : theme.isGlass ? 0.18 : 0.08
            )} 0%, transparent 52%)
          `,
    }),
    [ambientHighlight, ambientTertiary, useWebGL, theme.isGlass]
  );

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      className={`pointer-events-none ${
        scoped ? 'absolute inset-0 z-0' : 'fixed inset-0 z-0'
      } overflow-hidden`}
      style={rootStyle}
    >
      {/* Procedural WebGL GLSL Material Layer */}
      {useWebGL && (
        <WebGLMaterialCanvas
          materialVariant={theme.materialVariant}
          effect={theme.effect}
          ambientStart={ambientStart}
          ambientEnd={ambientEnd}
          ambientHighlight={ambientHighlight}
          ambientTertiary={ambientTertiary}
          frameIntervalMs={frameIntervalMs}
          animate={shouldAnimate}
          paused={paused}
          flashRef={flashRef}
          scoped={scoped}
          className="absolute inset-0 opacity-95"
        />
      )}

      {/* Atmospheric Mesh Fallback / Accent Glaze */}
      <div
        className={`absolute -inset-[12%] ${
          driftActive ? 'ambient-drift-active' : ''
        }`}
        style={meshStyle}
      />

      {packAsset?.textureSvg && (
        <div
          className="absolute inset-0 opacity-45 transition-opacity duration-500"
          style={{
            backgroundImage: `url("${packAsset.textureSvg}")`,
            backgroundRepeat: 'repeat',
          }}
        />
      )}

      {effect !== 'none' && (
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full opacity-95"
        />
      )}
    </div>
  );
});
