import React, { useEffect, useRef } from 'react';
import { useTheme } from '../theme/ThemeProvider';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { BurstIntensity } from '../utils/motion';

export function shouldRunCelebrationBurst(opts: {
  burstKey: number;
  burstIntensity: BurstIntensity;
  prefersReduced: boolean;
  isHidden: boolean;
}): boolean {
  if (opts.burstKey <= 0) return false;
  if (opts.burstIntensity === 'none') return false;
  if (opts.prefersReduced) return false;
  if (opts.isHidden) return false;
  return true;
}

interface CelebrationCanvasProps {
  burstKey: number;
  burstIntensity?: BurstIntensity;
  accentHex?: string | null;
}

export const CelebrationCanvas: React.FC<CelebrationCanvasProps> = React.memo(({
  burstKey,
  burstIntensity = 'goal',
  accentHex,
}) => {
  const { theme, frameIntervalMs, ambientHighlight, ambientTertiary } = useTheme();
  const prefersReduced = usePrefersReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const isHidden =
      typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (
      !shouldRunCelebrationBurst({
        burstKey,
        burstIntensity,
        prefersReduced,
        isHidden,
      })
    ) {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const palette = [
      accentHex || theme.primary,
      ambientHighlight,
      ambientTertiary,
      theme.textPrimary,
      '#F59E0B',
    ];

    const isCompactViewport = width < 640;
    const particleCount =
      burstIntensity === 'milestone'
        ? isCompactViewport
          ? 42
          : 58
        : burstIntensity === 'goal'
        ? isCompactViewport
          ? 26
          : 36
        : 16;

    const totalDuration =
      burstIntensity === 'milestone'
        ? 1.35
        : burstIntensity === 'goal'
        ? 1.05
        : 0.72;

    const originX = width * 0.5;
    const originY = height * 0.42;

    const shapeKind: 'diamond' | 'orb' | 'petal' | 'shard' =
      theme.materialVariant === 'frost_ice' ||
      theme.materialVariant === 'holo_prism'
        ? 'diamond'
        : theme.materialVariant === 'sakura_twilight'
        ? 'petal'
        : theme.materialVariant === 'liquid_mercury' ||
          theme.materialVariant === 'bioluminescent' ||
          theme.materialVariant === 'summer_melt'
        ? 'orb'
        : 'shard';

    const particles = Array.from({ length: particleCount }, (_, i) => {
      const angle =
        (Math.PI * 2 * i) / particleCount + (Math.random() - 0.5) * 0.35;
      const baseSpeed =
        burstIntensity === 'milestone'
          ? 290
          : burstIntensity === 'goal'
          ? 240
          : 170;
      const speed = baseSpeed + Math.random() * (burstIntensity === 'milestone' ? 460 : 340);
      return {
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (burstIntensity === 'subtle' ? 110 : 190),
        size:
          (burstIntensity === 'milestone' ? 5 : 4) +
          Math.random() * (burstIntensity === 'subtle' ? 3.2 : 5),
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 14,
        color: palette[i % palette.length],
        alpha: 1,
      };
    });

    let animId = 0;
    let startTime = 0;
    let lastDraw = 0;
    let prevStep = 0;
    let cancelled = false;

    const stopAndClear = () => {
      cancelled = true;
      if (animId) {
        cancelAnimationFrame(animId);
        animId = 0;
      }
      ctx.clearRect(0, 0, width, height);
      canvas.width = 0;
      canvas.height = 0;
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stopAndClear();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const tick = (now: number) => {
      if (cancelled) return;
      if (!startTime) {
        startTime = now;
        prevStep = now;
      }
      const elapsedSec = (now - startTime) * 0.001;
      if (elapsedSec >= totalDuration) {
        stopAndClear();
        return;
      }
      animId = requestAnimationFrame(tick);
      if (lastDraw !== 0 && now - lastDraw < frameIntervalMs * 0.88) {
        return;
      }
      const dt = Math.min(0.05, (now - prevStep) * 0.001);
      prevStep = now;
      lastDraw = now;
      const damp = Math.pow(0.35, dt);
      const gravityStep = (burstIntensity === 'subtle' ? 680 : 840) * dt;
      const frameAlpha = Math.max(0, 1 - elapsedSec / (totalDuration * 0.92));

      ctx.clearRect(0, 0, width, height);

      // Subtle expanding radial halo ring for goal & milestone completions
      if (burstIntensity !== 'subtle' && elapsedSec < 0.52) {
        const progress = elapsedSec / 0.52;
        const maxR = burstIntensity === 'milestone' ? 165 : 112;
        const ringRadius = 18 + progress * maxR;
        ctx.save();
        ctx.globalAlpha = (1 - progress) * (burstIntensity === 'milestone' ? 0.55 : 0.36);
        ctx.strokeStyle = burstIntensity === 'milestone' ? '#F59E0B' : accentHex || theme.primary;
        ctx.lineWidth = burstIntensity === 'milestone' ? 3 : 2;
        ctx.beginPath();
        ctx.arc(originX, originY, ringRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      for (const p of particles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += gravityStep;
        p.vx *= damp;
        p.rot += p.vRot * dt;
        p.alpha = frameAlpha;
        if (p.alpha > 0.02) {
          if (shapeKind === 'orb') {
            ctx.globalAlpha = p.alpha;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * 0.48, 0, Math.PI * 2);
            ctx.fill();
            continue;
          }
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;

          if (shapeKind === 'petal') {
            ctx.beginPath();
            ctx.ellipse(0, 0, p.size * 0.68, p.size * 0.38, 0, 0, Math.PI * 2);
            ctx.fill();
          } else if (shapeKind === 'diamond') {
            const s = p.size * 0.65;
            ctx.beginPath();
            ctx.moveTo(0, -s);
            ctx.lineTo(s * 0.72, 0);
            ctx.lineTo(0, s);
            ctx.lineTo(-s * 0.72, 0);
            ctx.closePath();
            ctx.fill();
          } else {
            ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
          }
          ctx.restore();
        }
      }
      if (shapeKind === 'orb') {
        ctx.globalAlpha = 1;
      }
    };

    animId = requestAnimationFrame(tick);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stopAndClear();
    };
  }, [
    burstKey,
    burstIntensity,
    accentHex,
    prefersReduced,
    frameIntervalMs,
    theme.primary,
    theme.textPrimary,
    theme.materialVariant,
    ambientHighlight,
    ambientTertiary,
  ]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-50 h-full w-full"
    />
  );
});
