import React, { useEffect, useRef } from 'react';
import { useTheme } from '../theme/ThemeProvider';
import { rgba } from '../theme/contrast';
import { AIZEN_PACK_ASSETS } from '../theme/packAssets';

interface AmbientBackdropProps {
  ambientMotionEnabled: boolean;
}

export const AmbientBackdrop: React.FC<AmbientBackdropProps> = ({
  ambientMotionEnabled,
}) => {
  const {
    theme,
    frameIntervalMs,
    ambientStart,
    ambientEnd,
    ambientHighlight,
    ambientTertiary,
  } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const effect = theme.effect ?? 'none';
  const isAizenTouch = theme.category === 'aizens_touch';
  const packAsset = AIZEN_PACK_ASSETS[theme.id];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || effect === 'none') return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const shouldAnimate = (ambientMotionEnabled || isAizenTouch) && !prefersReduced;

    let animId = 0;
    let width = 0;
    let height = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const particles = Array.from({ length: 34 }, (_, i) => ({
      x: ((i * 97 + 13) % 100) / 100,
      y: ((i * 53 + 7) % 100) / 100,
      r: 2.8 + (i % 5) * 1.35,
      speed: 0.12 + (i % 7) * 0.045,
      phase: i * 0.85,
    }));

    const raindrops = Array.from({ length: 96 }, (_, i) => ({
      x: ((i * 73 + 19) % 1000) / 1000,
      y: ((i * 137 + 31) % 1000) / 1000,
      len: 14 + (i % 6) * 5,
      speed: 440 + (i % 8) * 65,
      alpha: 0.16 + (i % 5) * 0.07,
      width: i % 4 === 0 ? 1.4 : 0.9,
    }));

    const petals = Array.from({ length: 28 }, (_, i) => ({
      x: ((i * 89 + 11) % 1000) / 1000,
      y: ((i * 151 + 23) % 1000) / 1000,
      size: 5 + (i % 4) * 1.9,
      speedY: 26 + (i % 6) * 7,
      speedX: 18 + (i % 5) * 5,
      phase: i * 1.13,
      spin: 0.9 + (i % 4) * 0.35,
      tone: i % 3,
    }));

    // Lightning state (runs deterministically on wall-clock timeMs)
    let nextLightningSec = 1.6;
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
        cx += pseudo * 26;
        cy += (maxH / steps) * (0.85 + Math.abs(Math.cos(seed + i)) * 0.3);
        main.push({ x: cx, y: cy });
        if (i >= 2 && i <= 7 && i % 2 === 0) {
          const branch: Array<{ x: number; y: number }> = [{ x: cx, y: cy }];
          let bx = cx;
          let by = cy;
          const dir = pseudo >= 0 ? 1 : -1;
          for (let b = 0; b < 3; b++) {
            bx += dir * (16 + ((b * 11 + i * 7) % 14));
            by += 18 + ((b * 9 + seed) % 14);
            branch.push({ x: bx, y: by });
          }
          branches.push(branch);
        }
      }
      return { main, branches };
    };

    let spriteImg: HTMLImageElement | null = null;
    if (packAsset?.iconSvg) {
      const img = new Image();
      img.src = packAsset.iconSvg;
      img.onload = () => {
        spriteImg = img;
      };
    }

    let lastRenderTime = 0;

    const renderFrame = (timeMs: number) => {
      if (shouldAnimate) {
        animId = requestAnimationFrame(renderFrame);
        if (lastRenderTime !== 0 && timeMs - lastRenderTime < frameIntervalMs * 0.88) {
          return;
        }
        lastRenderTime = timeMs;
      }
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
          const grad = ctx.createLinearGradient(0, yBase - 60, 0, yBase + 160);
          const col = i % 2 === 0 ? ambientHighlight : ambientTertiary;
          grad.addColorStop(0, rgba(col, 0.16));
          grad.addColorStop(1, rgba(col, 0));
          ctx.fillStyle = grad;
          ctx.fill();
        }
      } else if (effect === 'frozen_liquid') {
        const isFrostIce = theme.materialVariant === 'frost_ice';
        particles.forEach((p, idx) => {
          const px =
            (p.x * width + Math.sin(t * p.speed + p.phase) * 24 + width) % width;
          const py = ((p.y * height + t * p.speed * 18) % (height + 40)) - 20;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(t * 0.2 + p.phase);
          if (spriteImg && idx % 3 === 0) {
            ctx.globalAlpha = theme.isDark ? 0.34 : 0.45;
            const sz = p.r * 5.2;
            ctx.drawImage(spriteImg, -sz / 2, -sz / 2, sz, sz);
          } else {
            ctx.strokeStyle = rgba(
              idx % 2 === 0 ? ambientHighlight : ambientTertiary,
              theme.isDark ? 0.28 : isFrostIce ? 0.42 : 0.32
            );
            ctx.lineWidth = isFrostIce ? 1.35 : 1.2;
            const s = p.r * (isFrostIce ? 2.4 : 2.2);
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
        if (isObsidian) {
          const baseGlow = ctx.createLinearGradient(0, height * 0.55, 0, height);
          baseGlow.addColorStop(0, 'rgba(249, 115, 22, 0)');
          baseGlow.addColorStop(1, 'rgba(234, 88, 12, 0.2)');
          ctx.fillStyle = baseGlow;
          ctx.fillRect(0, height * 0.55, width, height * 0.45);
        }
        particles.forEach((p, idx) => {
          const px =
            (p.x * width + Math.sin(t * 0.7 + p.phase) * 32 + width) % width;
          const py =
            height -
            ((p.y * height + t * p.speed * (isObsidian ? 58 : 42)) %
              (height + 40)) +
            20;
          const radius = isObsidian ? p.r * 2.8 : p.r * 3.5;
          const grad = ctx.createRadialGradient(px, py, 0, px, py, radius);
          const col = idx % 2 === 0 ? ambientHighlight : ambientTertiary;
          grad.addColorStop(0, rgba(col, isObsidian ? 0.56 : 0.42));
          grad.addColorStop(1, rgba(col, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fill();
        });
      } else if (effect === 'cosmic_prism') {
        for (let i = 0; i < 4; i++) {
          const cx = width * (0.2 + i * 0.22) + Math.sin(t * 0.3 + i) * 36;
          const cy =
            height * (0.28 + (i % 2) * 0.32) + Math.cos(t * 0.25 + i) * 32;
          const rad = Math.min(width, height) * (0.24 + (i % 2) * 0.08);
          const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
          const col = i % 2 === 0 ? ambientHighlight : ambientTertiary;
          grad.addColorStop(0, rgba(col, 0.24));
          grad.addColorStop(1, rgba(col, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (effect === 'rain_lightning') {
        // Trigger sudden thunderstorm lightning every ~5-8s when animating
        if (shouldAnimate && t >= nextLightningSec) {
          lightningStartSec = t;
          lightningSeed = Math.floor(t * 13) + 1;
          lightningXRatio = 0.18 + ((lightningSeed * 37) % 64) / 100;
          nextLightningSec = t + 4.8 + ((lightningSeed * 19) % 38) / 10;
        }

        const elapsedBolt = t - lightningStartSec;
        let flashIntensity = 0;
        if (elapsedBolt >= 0 && elapsedBolt < 0.42) {
          // Double-flicker lightning curve
          if (elapsedBolt < 0.09) {
            flashIntensity = 0.9;
          } else if (elapsedBolt < 0.16) {
            flashIntensity = 0.22;
          } else if (elapsedBolt < 0.26) {
            flashIntensity = 0.72;
          } else {
            flashIntensity = Math.max(0, 0.72 * (1 - (elapsedBolt - 0.26) / 0.16));
          }
        }

        if (flashIntensity > 0) {
          const cloudFlash = ctx.createRadialGradient(
            width * lightningXRatio,
            height * 0.1,
            10,
            width * lightningXRatio,
            height * 0.35,
            Math.max(width, height) * 0.75
          );
          cloudFlash.addColorStop(0, `rgba(224, 242, 254, ${0.42 * flashIntensity})`);
          cloudFlash.addColorStop(0.5, `rgba(147, 197, 253, ${0.2 * flashIntensity})`);
          cloudFlash.addColorStop(1, 'rgba(15, 23, 42, 0)');
          ctx.fillStyle = cloudFlash;
          ctx.fillRect(0, 0, width, height);

          // Draw branching bolt
          const { main, branches } = buildBoltSegments(
            width * lightningXRatio,
            0,
            height * 0.56,
            lightningSeed
          );
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.shadowColor = 'rgba(125, 211, 252, 0.95)';
          ctx.shadowBlur = 18;
          ctx.strokeStyle = `rgba(224, 242, 254, ${0.9 * flashIntensity})`;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          main.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          });
          ctx.stroke();

          ctx.lineWidth = 1.2;
          ctx.strokeStyle = `rgba(186, 230, 253, ${0.72 * flashIntensity})`;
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

        // Update live --storm-flash CSS var so card bezels illuminate with lightning
        document.documentElement.style.setProperty(
          '--storm-flash',
          flashIntensity > 0.01 ? flashIntensity.toFixed(2) : '0'
        );

        // Angled falling rain streaks (two depth layers)
        const windDx = -0.22;
        ctx.save();
        ctx.lineCap = 'round';
        raindrops.forEach((d, idx) => {
          const depthScale = idx % 3 === 0 ? 1.25 : 0.78;
          const py = ((d.y * height + t * d.speed * depthScale) % (height + 40)) - 20;
          const px =
            ((d.x * width + t * d.speed * depthScale * windDx) % width + width) % width;
          ctx.strokeStyle = `rgba(191, 219, 254, ${
            d.alpha * (idx % 3 === 0 ? 1.15 : 0.7) + flashIntensity * 0.28
          })`;
          ctx.lineWidth = d.width * (idx % 3 === 0 ? 1.15 : 0.85);
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + d.len * depthScale * windDx, py + d.len * depthScale);
          ctx.stroke();

          // Subtle splash micro-arc near bottom edge
          if (idx % 5 === 0 && py > height - 24) {
            const splashR = ((py - (height - 24)) / 24) * 7;
            ctx.strokeStyle = `rgba(186, 230, 253, ${0.24 * (1 - splashR / 7)})`;
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            ctx.arc(px, height - 3, splashR, Math.PI, 0);
            ctx.stroke();
          }
        });
        ctx.restore();
      } else if (effect === 'heat_melt') {
        // Sunlit water/glass caustic light mesh + golden sunbeams
        ctx.save();
        for (let i = 0; i < 4; i++) {
          const yBase = height * (0.18 + i * 0.21);
          ctx.beginPath();
          ctx.moveTo(0, yBase);
          for (let x = 0; x <= width; x += 24) {
            const caustic =
              Math.sin(x * 0.006 + t * (0.45 + i * 0.1) + i * 1.3) * 32 +
              Math.cos(x * 0.011 - t * 0.35 + i) * 16;
            ctx.lineTo(x, yBase + caustic);
          }
          ctx.strokeStyle =
            i % 2 === 0 ? 'rgba(255, 251, 235, 0.42)' : 'rgba(245, 158, 11, 0.2)';
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }
        for (let i = 0; i < 3; i++) {
          const xStart = width * (0.12 + i * 0.34) + Math.sin(t * 0.25 + i) * 35;
          const beam = ctx.createLinearGradient(xStart, 0, xStart + 180, height * 0.85);
          beam.addColorStop(0, 'rgba(251, 191, 36, 0.24)');
          beam.addColorStop(1, 'rgba(245, 158, 11, 0)');
          ctx.fillStyle = beam;
          ctx.beginPath();
          ctx.moveTo(xStart - 50, 0);
          ctx.lineTo(xStart + 90, 0);
          ctx.lineTo(xStart + 260, height);
          ctx.lineTo(xStart + 40, height);
          ctx.closePath();
          ctx.fill();
        }
        particles.slice(0, 24).forEach((p, idx) => {
          const px =
            (p.x * width + Math.sin(t * 0.55 + p.phase) * 26 + width) % width;
          const py = height - ((p.y * height + t * p.speed * 26) % (height + 40)) + 20;
          const rad = p.r * 4.2;
          const grad = ctx.createRadialGradient(px, py, 0, px, py, rad);
          grad.addColorStop(
            0,
            idx % 2 === 0 ? 'rgba(245, 158, 11, 0.32)' : 'rgba(251, 146, 60, 0.26)'
          );
          grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();
      } else if (effect === 'apocalyptic_ash') {
        // Volumetric olive-amber shafts + drifting smog & spores
        for (let i = 0; i < 3; i++) {
          const cx = width * (0.18 + i * 0.32) + Math.sin(t * 0.16 + i) * 48;
          const cy = height * (0.28 + (i % 2) * 0.42) + Math.cos(t * 0.14 + i) * 26;
          const rad = Math.min(width, height) * 0.36;
          const smog = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
          smog.addColorStop(0, 'rgba(101, 163, 13, 0.17)');
          smog.addColorStop(1, 'rgba(20, 24, 18, 0)');
          ctx.fillStyle = smog;
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.fill();
        }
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
              ? 'rgba(163, 230, 53, 0.48)'
              : 'rgba(168, 162, 158, 0.36)';
          ctx.beginPath();
          ctx.arc(px, py, idx % 3 === 0 ? 2.2 : 1.5, 0, Math.PI * 2);
          ctx.fill();
        });
      } else if (effect === 'liquid_mercury') {
        // Undulating mirror-silver caustic waves & chrome orbs
        for (let i = 0; i < 4; i++) {
          const yBase = height * (0.2 + i * 0.22);
          ctx.beginPath();
          ctx.moveTo(0, yBase);
          for (let x = 0; x <= width; x += 28) {
            const wave =
              Math.sin(x * 0.005 + t * (0.6 + i * 0.12) + i) * 28 +
              Math.cos(x * 0.009 - t * 0.45) * 14;
            ctx.lineTo(x, yBase + wave);
          }
          ctx.strokeStyle =
            i % 2 === 0 ? 'rgba(241, 245, 249, 0.2)' : 'rgba(148, 163, 184, 0.16)';
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }
        particles.slice(0, 16).forEach((p) => {
          const px = (p.x * width + Math.sin(t * 0.35 + p.phase) * 32 + width) % width;
          const py = (p.y * height + Math.cos(t * 0.28 + p.phase) * 24 + height) % height;
          const grad = ctx.createRadialGradient(px - 2, py - 2, 0, px, py, p.r * 3.2);
          grad.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
          grad.addColorStop(0.5, 'rgba(148, 163, 184, 0.16)');
          grad.addColorStop(1, 'rgba(148, 163, 184, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, p.r * 3.2, 0, Math.PI * 2);
          ctx.fill();
        });
      } else if (effect === 'bioluminescent') {
        // Deep underwater shafts + glowing plankton orbs
        for (let i = 0; i < 3; i++) {
          const xTop = width * (0.18 + i * 0.3) + Math.sin(t * 0.2 + i) * 30;
          const ray = ctx.createLinearGradient(xTop, 0, xTop + 80, height * 0.75);
          ray.addColorStop(0, 'rgba(45, 212, 191, 0.2)');
          ray.addColorStop(1, 'rgba(10, 25, 47, 0)');
          ctx.fillStyle = ray;
          ctx.beginPath();
          ctx.moveTo(xTop - 36, 0);
          ctx.lineTo(xTop + 56, 0);
          ctx.lineTo(xTop + 170, height * 0.85);
          ctx.lineTo(xTop - 20, height * 0.85);
          ctx.closePath();
          ctx.fill();
        }
        particles.forEach((p, idx) => {
          const pulse = 0.55 + 0.45 * Math.sin(t * 1.4 + p.phase);
          const px =
            (p.x * width + Math.sin(t * 0.45 + p.phase) * 30 + width) % width;
          const py =
            height - ((p.y * height + t * p.speed * 20) % (height + 40)) + 20;
          const r = p.r * 2.8;
          const glow = ctx.createRadialGradient(px, py, 0, px, py, r);
          glow.addColorStop(
            0,
            idx % 2 === 0
              ? `rgba(45, 212, 191, ${0.58 * pulse})`
              : `rgba(56, 189, 248, ${0.5 * pulse})`
          );
          glow.addColorStop(1, 'rgba(45, 212, 191, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();
        });
      } else if (effect === 'sakura_petals') {
        // Ink-wash twilight mist waves + tumbling translucent blossoms
        for (let i = 0; i < 2; i++) {
          const yBase = height * (0.68 + i * 0.14);
          ctx.beginPath();
          ctx.moveTo(0, yBase);
          for (let x = 0; x <= width; x += 36) {
            const wave = Math.sin(x * 0.003 + t * 0.2 + i) * 24;
            ctx.lineTo(x, yBase + wave);
          }
          ctx.lineTo(width, height);
          ctx.lineTo(0, height);
          ctx.closePath();
          ctx.fillStyle =
            i === 0 ? 'rgba(244, 114, 182, 0.06)' : 'rgba(253, 186, 116, 0.05)';
          ctx.fill();
        }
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
              ? 'rgba(251, 207, 232, 0.65)'
              : pt.tone === 1
              ? 'rgba(244, 114, 182, 0.5)'
              : 'rgba(249, 168, 212, 0.58)';
          ctx.beginPath();
          ctx.ellipse(0, 0, pt.size, pt.size * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });
      } else if (effect === 'holo_beams') {
        const beamColors = [
          'rgba(56, 189, 248, 0.2)',
          'rgba(192, 132, 252, 0.2)',
          'rgba(244, 114, 182, 0.19)',
          'rgba(52, 211, 153, 0.18)',
        ];
        beamColors.forEach((col, i) => {
          const xOff = width * (0.12 + i * 0.24) + Math.sin(t * 0.35 + i * 1.4) * 48;
          const grad = ctx.createLinearGradient(xOff, 0, xOff + 140, height);
          grad.addColorStop(0, col);
          grad.addColorStop(0.6, col);
          grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(xOff - 60, 0);
          ctx.lineTo(xOff + 70, 0);
          ctx.lineTo(xOff + 240, height);
          ctx.lineTo(xOff + 60, height);
          ctx.closePath();
          ctx.fill();
        });
        // Specular diamond prism glints
        particles.slice(0, 14).forEach((p, idx) => {
          const twinkle = 0.25 + 0.75 * Math.abs(Math.sin(t * 1.3 + p.phase));
          const px = (p.x * width + Math.sin(t * 0.2 + p.phase) * 16 + width) % width;
          const py = (p.y * height + Math.cos(t * 0.2 + p.phase) * 16 + height) % height;
          const s = 4 + (idx % 3) * 2;
          ctx.fillStyle = `rgba(255, 255, 255, ${0.42 * twinkle})`;
          ctx.beginPath();
          ctx.moveTo(px, py - s);
          ctx.lineTo(px + s * 0.6, py);
          ctx.lineTo(px, py + s);
          ctx.lineTo(px - s * 0.6, py);
          ctx.closePath();
          ctx.fill();
        });
      }
    };

    if (shouldAnimate) {
      animId = requestAnimationFrame(renderFrame);
    } else {
      renderFrame(0);
    }

    return () => {
      window.removeEventListener('resize', resize);
      if (animId) cancelAnimationFrame(animId);
      document.documentElement.style.setProperty('--storm-flash', '0');
    };
  }, [
    effect,
    ambientMotionEnabled,
    isAizenTouch,
    frameIntervalMs,
    packAsset?.iconSvg,
    ambientHighlight,
    ambientTertiary,
    theme.isDark,
    theme.materialVariant,
  ]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      style={{
        background: `linear-gradient(145deg, ${ambientStart} 0%, ${ambientEnd} 100%)`,
      }}
    >
      {/* Layered Liquid Glass Mesh Orbs */}
      <div
        className={`absolute -inset-[12%] ${
          ambientMotionEnabled || isAizenTouch ? 'ambient-drift-active' : ''
        }`}
        style={{
          backgroundImage: `
            radial-gradient(circle at 16% 18%, ${rgba(
              ambientHighlight,
              theme.isGlass ? 0.26 : 0.11
            )} 0%, transparent 46%),
            radial-gradient(circle at 84% 22%, ${rgba(
              ambientTertiary,
              theme.isGlass ? 0.28 : 0.16
            )} 0%, transparent 48%),
            radial-gradient(circle at 52% 86%, ${rgba(
              ambientHighlight,
              theme.isGlass ? 0.18 : 0.08
            )} 0%, transparent 52%)
          `,
        }}
      />
      {packAsset?.textureSvg && (
        <div
          className="absolute inset-0 opacity-65 transition-opacity duration-500"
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
};
