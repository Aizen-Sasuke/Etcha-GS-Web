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
  const { theme, ambientHighlight, ambientTertiary } = useTheme();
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

    const particles = Array.from({ length: 42 }, (_, i) => {
      const angle = (Math.PI * 2 * i) / 42 + (Math.random() - 0.5) * 0.35;
      const speed = 3.5 + Math.random() * 6.5;
      return {
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 3.2,
        size: 4 + Math.random() * 5,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.25,
        color: palette[i % palette.length],
        alpha: 1,
      };
    });

    let animId = 0;
    let frame = 0;

    const tick = () => {
      frame++;
      ctx.clearRect(0, 0, width, height);
      let alive = false;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.22;
        p.vx *= 0.985;
        p.rot += p.vRot;
        p.alpha = Math.max(0, 1 - frame / 68);
        if (p.alpha > 0.02) {
          alive = true;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
          ctx.restore();
        }
      }
      if (alive && frame < 75) {
        animId = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [burstKey, accentHex, theme.primary, theme.textPrimary, ambientHighlight, ambientTertiary]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-50 h-full w-full"
    />
  );
};
