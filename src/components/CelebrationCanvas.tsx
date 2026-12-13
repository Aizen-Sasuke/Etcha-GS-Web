import React, { useEffect, useRef } from 'react';
import { useTheme } from '../theme/ThemeProvider';

interface CelebrationCanvasProps {
  burstKey: number;
  accentHex?: string | null;
}

export const CelebrationCanvas: React.FC<CelebrationCanvasProps> = ({
  burstKey,
  accentHex,
}) => {
  const { theme, frameIntervalMs, ambientHighlight, ambientTertiary } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (burstKey === 0) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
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

    const originX = width * 0.5;
    const originY = height * 0.42;

    const particles = Array.from({ length: 48 }, (_, i) => {
      const angle = (Math.PI * 2 * i) / 48 + (Math.random() - 0.5) * 0.35;
      const speed = 240 + Math.random() * 420;
      return {
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 190,
        size: 4 + Math.random() * 5,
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

    const tick = (now: number) => {
      if (!startTime) {
        startTime = now;
        prevStep = now;
      }
      const elapsedSec = (now - startTime) * 0.001;
      if (elapsedSec >= 1.25) {
        ctx.clearRect(0, 0, width, height);
        return;
      }
      animId = requestAnimationFrame(tick);
      if (lastDraw !== 0 && now - lastDraw < frameIntervalMs * 0.88) {
        return;
      }
      const dt = Math.min(0.05, (now - prevStep) * 0.001);
      prevStep = now;
      lastDraw = now;

      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 860 * dt;
        p.vx *= Math.pow(0.35, dt);
        p.rot += p.vRot * dt;
        p.alpha = Math.max(0, 1 - elapsedSec / 1.15);
        if (p.alpha > 0.02) {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
          ctx.restore();
        }
      }
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [
    burstKey,
    accentHex,
    frameIntervalMs,
    theme.primary,
    theme.textPrimary,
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
};
