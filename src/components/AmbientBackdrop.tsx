import React, { useEffect, useRef } from 'react';
import { useTheme } from '../theme/ThemeProvider';
import { rgba } from '../theme/contrast';

interface AmbientBackdropProps {
  ambientMotionEnabled: boolean;
}

export const AmbientBackdrop: React.FC<AmbientBackdropProps> = ({
  ambientMotionEnabled,
}) => {
  const { theme, ambientStart, ambientEnd, ambientHighlight, ambientTertiary } =
    useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const effect = theme.effect ?? 'none';

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || effect === 'none') return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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

    const particles = Array.from({ length: 28 }, (_, i) => ({
      x: ((i * 97) % 100) / 100,
      y: ((i * 53) % 100) / 100,
      r: 3 + (i % 5) * 1.4,
      speed: 0.12 + (i % 7) * 0.04,
      phase: i * 0.85,
    }));

    const renderFrame = (timeMs: number) => {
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
        particles.forEach((p, idx) => {
          const px =
            ((p.x * width + Math.sin(t * p.speed + p.phase) * 24 + width) % width);
          const py =
            ((p.y * height + t * p.speed * 18) % (height + 40)) - 20;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(t * 0.2 + p.phase);
          ctx.strokeStyle = rgba(
            idx % 2 === 0 ? ambientHighlight : ambientTertiary,
            theme.isDark ? 0.26 : 0.32
          );
          ctx.lineWidth = 1.2;
          const s = p.r * 2.2;
          ctx.beginPath();
          ctx.moveTo(0, -s);
          ctx.lineTo(s * 0.85, 0);
          ctx.lineTo(0, s);
          ctx.lineTo(-s * 0.85, 0);
          ctx.closePath();
          ctx.stroke();
          ctx.restore();
        });
      } else if (effect === 'volcano_magma') {
        particles.forEach((p, idx) => {
          const px =
            ((p.x * width + Math.sin(t * 0.6 + p.phase) * 28 + width) % width);
          const py =
            height - ((p.y * height + t * p.speed * 42) % (height + 40)) + 20;
          const grad = ctx.createRadialGradient(px, py, 0, px, py, p.r * 3.5);
          const col = idx % 2 === 0 ? ambientHighlight : ambientTertiary;
          grad.addColorStop(0, rgba(col, 0.42));
          grad.addColorStop(1, rgba(col, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, p.r * 3.5, 0, Math.PI * 2);
          ctx.fill();
        });
      } else if (effect === 'cosmic_prism') {
        for (let i = 0; i < 4; i++) {
          const cx = width * (0.2 + i * 0.22) + Math.sin(t * 0.3 + i) * 36;
          const cy = height * (0.28 + (i % 2) * 0.32) + Math.cos(t * 0.25 + i) * 32;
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
      }

      if (ambientMotionEnabled && !prefersReduced) {
        animId = requestAnimationFrame(renderFrame);
      }
    };

    renderFrame(0);

    return () => {
      window.removeEventListener('resize', resize);
      if (animId) cancelAnimationFrame(animId);
    };
  }, [effect, ambientMotionEnabled, ambientHighlight, ambientTertiary, theme.isDark]);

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
          ambientMotionEnabled ? 'ambient-drift-active' : ''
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
      {effect !== 'none' && (
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full opacity-90"
        />
      )}
    </div>
  );
};
