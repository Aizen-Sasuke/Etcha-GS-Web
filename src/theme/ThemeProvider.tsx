import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { MotionConfig } from 'motion/react';
import {
  AnimationRefreshRate,
  FontKey,
  GlassRenderMode,
  ThemeDefinition,
} from '../types/etcha';
import { accentOnSurface, contrastOn, mixColors, rgba } from './contrast';
import { FONT_DEFINITIONS, resolveAmbientColors, resolveTheme } from './themes';

export interface MotionSpringConfig {
  type: 'spring';
  stiffness: number;
  damping: number;
  mass: number;
}

export interface ThemeContextValue {
  theme: ThemeDefinition;
  fontCss: string;
  glassMode: 'optical' | 'blur';
  refreshRate: AnimationRefreshRate;
  frameIntervalMs: number;
  springConfig: MotionSpringConfig;
  isLockedPack: boolean;
  onPrimary: string;
  accentSafe: string;
  accentOnBg: string;
  ambientStart: string;
  ambientEnd: string;
  ambientHighlight: string;
  ambientTertiary: string;
  surfaceTint: (hex: string, surfaceAlpha?: number) => string;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const useTheme = () => {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
};

export function normalizeRefreshRate(rate?: string): AnimationRefreshRate {
  return rate === '60' || rate === '100' || rate === '120' ? rate : '120';
}

export function getFrameIntervalMs(hz: AnimationRefreshRate): number {
  if (hz === '60') return 1000 / 60;
  if (hz === '100') return 1000 / 100;
  return 1000 / 120;
}

export function getSpringConfig(hz: AnimationRefreshRate): MotionSpringConfig {
  if (hz === '60') {
    return { type: 'spring', stiffness: 320, damping: 26, mass: 0.9 };
  }
  if (hz === '100') {
    return { type: 'spring', stiffness: 400, damping: 28, mass: 0.8 };
  }
  return { type: 'spring', stiffness: 490, damping: 30, mass: 0.72 };
}

export function isChromiumEngine(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    Boolean((window as unknown as { chrome?: unknown }).chrome) &&
    !/Firefox|FxiOS/i.test(navigator.userAgent)
  );
}

export function computeThemeStyleBundle(
  theme: ThemeDefinition,
  fontKey: FontKey,
  glassRenderMode: GlassRenderMode,
  refreshRate: AnimationRefreshRate
) {
  const isLockedPack = theme.category === 'aizens_touch';
  const fontCss =
    isLockedPack && theme.packFontCss
      ? theme.packFontCss
      : FONT_DEFINITIONS.find((f) => f.id === fontKey)?.cssFamily ??
        FONT_DEFINITIONS[0].cssFamily;

  const effectiveGlassMode: 'optical' | 'blur' =
    glassRenderMode === 'optical'
      ? 'optical'
      : glassRenderMode === 'blur'
      ? 'blur'
      : theme.category === 'aizens_touch'
      ? 'optical'
      : 'blur';

  const onPrimary = contrastOn(theme.primary);
  const accentSafe = accentOnSurface(theme.primary, theme.card, theme.textPrimary, 4.5);
  const accentOnBg = accentOnSurface(
    theme.primary,
    theme.background,
    theme.textPrimary,
    4.5
  );
  const ambient = resolveAmbientColors(theme);

  const isOptical = effectiveGlassMode === 'optical';
  const cardAlpha = isOptical
    ? theme.category === 'aizens_touch'
      ? theme.alpha ?? (theme.isDark ? 0.34 : 0.48)
      : theme.isDark
      ? 0.42
      : 0.52
    : theme.isGlass
    ? Math.max(0.56, theme.alpha ?? 0.62)
    : 0.84;

  const elevatedAlpha = isOptical
    ? Math.min(0.68, cardAlpha + 0.12)
    : theme.isGlass
    ? Math.min(0.84, (theme.alpha ?? 0.62) + 0.16)
    : 0.92;

  const dockAlpha = isOptical
    ? theme.isDark
      ? 0.54
      : 0.66
    : theme.isGlass
    ? 0.72
    : 0.86;
  const modalAlpha = isOptical
    ? theme.isDark
      ? 0.76
      : 0.84
    : theme.isGlass
    ? 0.86
    : 0.94;

  const elevatedBase = theme.isDark
    ? mixColors(theme.card, '#FFFFFF', 0.07)
    : mixColors(theme.card, '#FFFFFF', 0.35);

  const glassCardBg = rgba(theme.card, cardAlpha);
  const glassElevatedBg = rgba(elevatedBase, elevatedAlpha);
  const glassSubtleBg = theme.isDark
    ? rgba('#FFFFFF', isOptical ? 0.055 : 0.06)
    : rgba(theme.border, isOptical ? 0.065 : 0.075);
  const glassDockBg = rgba(
    theme.isDark ? theme.card : theme.background,
    dockAlpha
  );
  const glassModalBg = rgba(
    theme.isDark ? theme.card : theme.background,
    modalAlpha
  );

  const specularTopEdge = theme.isDark
    ? rgba('#FFFFFF', isOptical ? 0.54 : theme.isGlass ? 0.36 : 0.18)
    : rgba('#FFFFFF', isOptical ? 0.94 : theme.isGlass ? 0.85 : 0.68);
  const specularBottomEdge = theme.isDark
    ? rgba(theme.border, isOptical ? 0.52 : 0.45)
    : rgba(theme.border, 0.22);

  const rimBorder = rgba(theme.border, isOptical ? 0.44 : theme.isGlass ? 0.38 : 0.24);
  const glassSheen = theme.isDark
    ? rgba('#FFFFFF', isOptical ? 0.13 : theme.isGlass ? 0.09 : 0.05)
    : rgba('#FFFFFF', isOptical ? 0.45 : theme.isGlass ? 0.35 : 0.22);

  const displayFontCss = theme.displayFont
    ? `${theme.displayFont}, ${fontCss}`
    : fontCss;

  const motionDuration =
    refreshRate === '120' ? '160ms' : refreshRate === '100' ? '190ms' : '240ms';
  const ambientPulseDuration =
    refreshRate === '120' ? '14s' : refreshRate === '100' ? '18s' : '22s';

  const cssVars: Record<string, string> = {
    '--motion-duration': motionDuration,
    '--ambient-drift-duration': ambientPulseDuration,
    '--bg': theme.background,
    '--card': theme.card,
    '--primary': theme.primary,
    '--border': theme.border,
    '--text-primary': theme.textPrimary,
    '--text-secondary': theme.textSecondary,
    '--on-primary': onPrimary,
    '--accent-safe': accentSafe,
    '--accent-on-bg': accentOnBg,
    '--ambient-start': ambient.ambientStart,
    '--ambient-end': ambient.ambientEnd,
    '--ambient-highlight': ambient.ambientHighlight,
    '--ambient-tertiary': ambient.ambientTertiary,
    '--glass-card-bg': glassCardBg,
    '--glass-elevated-bg': glassElevatedBg,
    '--glass-subtle-bg': glassSubtleBg,
    '--glass-dock-bg': glassDockBg,
    '--glass-modal-bg': glassModalBg,
    '--specular-top': specularTopEdge,
    '--specular-bottom': specularBottomEdge,
    '--rim-border': rimBorder,
    '--glass-sheen': glassSheen,
    '--font-family': fontCss,
    '--display-font': displayFontCss,
  };

  return {
    isLockedPack,
    fontCss,
    effectiveGlassMode,
    onPrimary,
    accentSafe,
    accentOnBg,
    ambient,
    cssVars,
  };
}

interface ThemeProviderProps {
  themeId: string;
  customPrimary: string;
  customBackground: string;
  fontKey: FontKey;
  glassRenderMode?: GlassRenderMode;
  refreshRate?: AnimationRefreshRate;
  children: React.ReactNode;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({
  themeId,
  customPrimary,
  customBackground,
  fontKey,
  glassRenderMode = 'auto',
  refreshRate = '120',
  children,
}) => {
  const theme = useMemo(
    () => resolveTheme(themeId, customPrimary, customBackground),
    [themeId, customPrimary, customBackground]
  );

  const normalizedHz = normalizeRefreshRate(refreshRate);
  const frameIntervalMs = useMemo(() => getFrameIntervalMs(normalizedHz), [normalizedHz]);
  const springConfig = useMemo(() => getSpringConfig(normalizedHz), [normalizedHz]);

  const computed = useMemo(
    () => computeThemeStyleBundle(theme, fontKey, glassRenderMode, normalizedHz),
    [theme, fontKey, glassRenderMode, normalizedHz]
  );

  useEffect(() => {
    const root = document.documentElement;
    if (theme.isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    root.dataset.themeScope = 'live';
    root.dataset.glassMode = computed.effectiveGlassMode;
    root.dataset.glassMaterial = theme.materialVariant ?? 'none';
    root.dataset.aizenStyle =
      theme.category === 'aizens_touch' ? theme.id : 'standard';
    root.dataset.refraction = isChromiumEngine() ? 'true' : 'false';
    root.dataset.refreshHz = normalizedHz;
    root.style.setProperty('--storm-flash', '0');

    for (const [k, v] of Object.entries(computed.cssVars)) {
      root.style.setProperty(k, v);
    }

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme.background);
    }
  }, [theme, normalizedHz, computed]);

  // Pointer-reactive Fresnel catchlights (--pointer-x / --pointer-y) gated to refresh cadence
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--pointer-x', '50%');
    root.style.setProperty('--pointer-y', '28%');

    if (typeof window === 'undefined') return;
    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    let rafId = 0;
    let lastEmit = 0;
    let latestX = 0.5;
    let latestY = 0.28;
    let reduced = Boolean(mq?.matches);

    const flush = (now: number) => {
      rafId = 0;
      if (reduced) return;
      if (lastEmit !== 0 && now - lastEmit < frameIntervalMs * 0.85) {
        rafId = requestAnimationFrame(flush);
        return;
      }
      lastEmit = now;
      root.style.setProperty('--pointer-x', `${(latestX * 100).toFixed(1)}%`);
      root.style.setProperty('--pointer-y', `${(latestY * 100).toFixed(1)}%`);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (reduced || window.innerWidth <= 0 || window.innerHeight <= 0) return;
      latestX = Math.max(0, Math.min(1, e.clientX / window.innerWidth));
      latestY = Math.max(0, Math.min(1, e.clientY / window.innerHeight));
      if (!rafId) {
        rafId = requestAnimationFrame(flush);
      }
    };

    const onReducedChange = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      if (reduced) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        root.style.setProperty('--pointer-x', '50%');
        root.style.setProperty('--pointer-y', '28%');
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    mq?.addEventListener('change', onReducedChange);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      mq?.removeEventListener('change', onReducedChange);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [frameIntervalMs]);

  const surfaceTint = useCallback((hex: string, a = 0.14) => rgba(hex, a), []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      fontCss: computed.fontCss,
      glassMode: computed.effectiveGlassMode,
      refreshRate: normalizedHz,
      frameIntervalMs,
      springConfig,
      isLockedPack: computed.isLockedPack,
      onPrimary: computed.onPrimary,
      accentSafe: computed.accentSafe,
      accentOnBg: computed.accentOnBg,
      ambientStart: computed.ambient.ambientStart,
      ambientEnd: computed.ambient.ambientEnd,
      ambientHighlight: computed.ambient.ambientHighlight,
      ambientTertiary: computed.ambient.ambientTertiary,
      surfaceTint,
    }),
    [
      theme,
      computed.fontCss,
      computed.effectiveGlassMode,
      normalizedHz,
      frameIntervalMs,
      springConfig,
      computed.isLockedPack,
      computed.onPrimary,
      computed.accentSafe,
      computed.accentOnBg,
      computed.ambient.ambientStart,
      computed.ambient.ambientEnd,
      computed.ambient.ambientHighlight,
      computed.ambient.ambientTertiary,
      surfaceTint,
    ]
  );

  return (
    <ThemeContext.Provider value={value}>
      <MotionConfig reducedMotion="user" transition={springConfig}>
        {children}
      </MotionConfig>
    </ThemeContext.Provider>
  );
};

interface PreviewThemeProviderProps {
  theme: ThemeDefinition;
  fontKey: FontKey;
  glassRenderMode: GlassRenderMode;
  refreshRate: AnimationRefreshRate;
  className?: string;
  children: React.ReactNode;
}

/**
 * Isolated theme context + CSS custom-property scope used inside Theme Studio's
 * live preview stage so previewing any theme never mutates the live application.
 */
export const PreviewThemeProvider: React.FC<PreviewThemeProviderProps> = ({
  theme,
  fontKey,
  glassRenderMode,
  refreshRate,
  className = '',
  children,
}) => {
  const previewRootRef = useRef<HTMLDivElement | null>(null);
  const pointerRafRef = useRef<number>(0);
  const pointerLastEmitRef = useRef<number>(0);
  const latestPointerRef = useRef<{ x: number; y: number }>({ x: 0.5, y: 0.28 });

  const normalizedHz = normalizeRefreshRate(refreshRate);
  const frameIntervalMs = useMemo(() => getFrameIntervalMs(normalizedHz), [normalizedHz]);
  const springConfig = useMemo(() => getSpringConfig(normalizedHz), [normalizedHz]);

  const computed = useMemo(
    () => computeThemeStyleBundle(theme, fontKey, glassRenderMode, normalizedHz),
    [theme, fontKey, glassRenderMode, normalizedHz]
  );

  useEffect(() => {
    return () => {
      if (pointerRafRef.current) {
        cancelAnimationFrame(pointerRafRef.current);
      }
    };
  }, []);

  const handlePreviewPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const el = previewRootRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    latestPointerRef.current = {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };

    if (!pointerRafRef.current) {
      const flush = (now: number) => {
        pointerRafRef.current = 0;
        if (
          pointerLastEmitRef.current !== 0 &&
          now - pointerLastEmitRef.current < frameIntervalMs * 0.85
        ) {
          pointerRafRef.current = requestAnimationFrame(flush);
          return;
        }
        pointerLastEmitRef.current = now;
        const target = previewRootRef.current;
        if (!target) return;
        target.style.setProperty(
          '--pointer-x',
          `${(latestPointerRef.current.x * 100).toFixed(1)}%`
        );
        target.style.setProperty(
          '--pointer-y',
          `${(latestPointerRef.current.y * 100).toFixed(1)}%`
        );
      };
      pointerRafRef.current = requestAnimationFrame(flush);
    }
  };

  const surfaceTint = useCallback((hex: string, a = 0.14) => rgba(hex, a), []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      fontCss: computed.fontCss,
      glassMode: computed.effectiveGlassMode,
      refreshRate: normalizedHz,
      frameIntervalMs,
      springConfig,
      isLockedPack: computed.isLockedPack,
      onPrimary: computed.onPrimary,
      accentSafe: computed.accentSafe,
      accentOnBg: computed.accentOnBg,
      ambientStart: computed.ambient.ambientStart,
      ambientEnd: computed.ambient.ambientEnd,
      ambientHighlight: computed.ambient.ambientHighlight,
      ambientTertiary: computed.ambient.ambientTertiary,
      surfaceTint,
    }),
    [
      theme,
      computed.fontCss,
      computed.effectiveGlassMode,
      normalizedHz,
      frameIntervalMs,
      springConfig,
      computed.isLockedPack,
      computed.onPrimary,
      computed.accentSafe,
      computed.accentOnBg,
      computed.ambient.ambientStart,
      computed.ambient.ambientEnd,
      computed.ambient.ambientHighlight,
      computed.ambient.ambientTertiary,
      surfaceTint,
    ]
  );

  return (
    <ThemeContext.Provider value={value}>
      <div
        ref={previewRootRef}
        data-theme-scope="preview"
        data-glass-mode={computed.effectiveGlassMode}
        data-glass-material={theme.materialVariant ?? 'none'}
        data-aizen-style={theme.category === 'aizens_touch' ? theme.id : 'standard'}
        data-refraction={isChromiumEngine() ? 'true' : 'false'}
        data-refresh-hz={normalizedHz}
        onPointerMove={handlePreviewPointerMove}
        className={`${theme.isDark ? 'dark ' : ''}${className}`.trim()}
        style={{
          ...(computed.cssVars as React.CSSProperties),
          '--storm-flash': '0',
          '--pointer-x': '50%',
          '--pointer-y': '28%',
          backgroundColor: theme.background,
          color: theme.textPrimary,
          fontFamily: computed.fontCss,
        } as React.CSSProperties}
      >
        {children}
      </div>
    </ThemeContext.Provider>
  );
};
