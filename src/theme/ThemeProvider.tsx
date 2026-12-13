import React, { createContext, useContext, useEffect, useMemo } from 'react';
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

interface ThemeContextValue {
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

  const normalizedHz: AnimationRefreshRate =
    refreshRate === '60' || refreshRate === '100' || refreshRate === '120'
      ? refreshRate
      : '120';

  const frameIntervalMs = useMemo(() => {
    if (normalizedHz === '60') return 1000 / 60;
    if (normalizedHz === '100') return 1000 / 100;
    return 1000 / 120;
  }, [normalizedHz]);

  const springConfig = useMemo<MotionSpringConfig>(() => {
    if (normalizedHz === '60') {
      return { type: 'spring', stiffness: 320, damping: 26, mass: 0.9 };
    }
    if (normalizedHz === '100') {
      return { type: 'spring', stiffness: 400, damping: 28, mass: 0.8 };
    }
    return { type: 'spring', stiffness: 490, damping: 30, mass: 0.72 };
  }, [normalizedHz]);

  const isLockedPack = theme.category === 'aizens_touch';

  const fontCss = useMemo(() => {
    if (isLockedPack && theme.packFontCss) {
      return theme.packFontCss;
    }
    return (
      FONT_DEFINITIONS.find((f) => f.id === fontKey)?.cssFamily ??
      FONT_DEFINITIONS[0].cssFamily
    );
  }, [fontKey, isLockedPack, theme.packFontCss]);

  const effectiveGlassMode: 'optical' | 'blur' = useMemo(() => {
    if (glassRenderMode === 'optical') return 'optical';
    if (glassRenderMode === 'blur') return 'blur';
    return theme.category === 'aizens_touch' ? 'optical' : 'blur';
  }, [glassRenderMode, theme.category]);

  const computed = useMemo(() => {
    const onPrimary = contrastOn(theme.primary);
    const accentSafe = accentOnSurface(theme.primary, theme.card, theme.textPrimary, 4.5);
    const accentOnBg = accentOnSurface(theme.primary, theme.background, theme.textPrimary, 4.5);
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

    const dockAlpha = isOptical ? (theme.isDark ? 0.56 : 0.66) : theme.isGlass ? 0.72 : 0.86;
    const modalAlpha = isOptical ? (theme.isDark ? 0.78 : 0.84) : theme.isGlass ? 0.86 : 0.94;

    const elevatedBase = theme.isDark
      ? mixColors(theme.card, '#FFFFFF', 0.07)
      : mixColors(theme.card, '#FFFFFF', 0.35);

    const glassCardBg = rgba(theme.card, cardAlpha);
    const glassElevatedBg = rgba(elevatedBase, elevatedAlpha);
    const glassSubtleBg = theme.isDark
      ? rgba('#FFFFFF', isOptical ? 0.055 : 0.06)
      : rgba(theme.border, isOptical ? 0.065 : 0.075);
    const glassDockBg = rgba(theme.isDark ? theme.card : theme.background, dockAlpha);
    const glassModalBg = rgba(theme.isDark ? theme.card : theme.background, modalAlpha);

    const specularTopEdge = theme.isDark
      ? rgba('#FFFFFF', isOptical ? 0.48 : theme.isGlass ? 0.34 : 0.18)
      : rgba('#FFFFFF', isOptical ? 0.92 : theme.isGlass ? 0.85 : 0.68);
    const specularBottomEdge = theme.isDark
      ? rgba(theme.border, isOptical ? 0.5 : 0.45)
      : rgba(theme.border, 0.2);

    const rimBorder = rgba(theme.border, isOptical ? 0.42 : theme.isGlass ? 0.38 : 0.24);
    const glassSheen = theme.isDark
      ? rgba('#FFFFFF', isOptical ? 0.12 : theme.isGlass ? 0.09 : 0.05)
      : rgba('#FFFFFF', isOptical ? 0.42 : theme.isGlass ? 0.35 : 0.22);

    const displayFontCss = theme.displayFont
      ? `${theme.displayFont}, ${fontCss}`
      : fontCss;

    return {
      onPrimary,
      accentSafe,
      accentOnBg,
      ambient,
      glassCardBg,
      glassElevatedBg,
      glassSubtleBg,
      glassDockBg,
      glassModalBg,
      specularTopEdge,
      specularBottomEdge,
      rimBorder,
      glassSheen,
      displayFontCss,
    };
  }, [theme, effectiveGlassMode, fontCss]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme.isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    const isChromium =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { chrome?: unknown }).chrome) &&
      !/Firefox|FxiOS/i.test(navigator.userAgent);

    root.dataset.glassMode = effectiveGlassMode;
    root.dataset.glassMaterial = theme.materialVariant ?? 'none';
    root.dataset.aizenStyle =
      theme.category === 'aizens_touch' ? theme.id : 'standard';
    root.dataset.refraction = isChromium ? 'true' : 'false';
    root.dataset.refreshHz = normalizedHz;
    root.style.setProperty('--storm-flash', '0');

    const motionDuration =
      normalizedHz === '120' ? '160ms' : normalizedHz === '100' ? '190ms' : '240ms';
    const ambientPulseDuration =
      normalizedHz === '120' ? '14s' : normalizedHz === '100' ? '18s' : '22s';
    root.style.setProperty('--motion-duration', motionDuration);
    root.style.setProperty('--ambient-drift-duration', ambientPulseDuration);

    root.style.setProperty('--bg', theme.background);
    root.style.setProperty('--card', theme.card);
    root.style.setProperty('--primary', theme.primary);
    root.style.setProperty('--border', theme.border);
    root.style.setProperty('--text-primary', theme.textPrimary);
    root.style.setProperty('--text-secondary', theme.textSecondary);
    root.style.setProperty('--on-primary', computed.onPrimary);
    root.style.setProperty('--accent-safe', computed.accentSafe);
    root.style.setProperty('--accent-on-bg', computed.accentOnBg);

    root.style.setProperty('--ambient-start', computed.ambient.ambientStart);
    root.style.setProperty('--ambient-end', computed.ambient.ambientEnd);
    root.style.setProperty('--ambient-highlight', computed.ambient.ambientHighlight);
    root.style.setProperty('--ambient-tertiary', computed.ambient.ambientTertiary);

    root.style.setProperty('--glass-card-bg', computed.glassCardBg);
    root.style.setProperty('--glass-elevated-bg', computed.glassElevatedBg);
    root.style.setProperty('--glass-subtle-bg', computed.glassSubtleBg);
    root.style.setProperty('--glass-dock-bg', computed.glassDockBg);
    root.style.setProperty('--glass-modal-bg', computed.glassModalBg);

    root.style.setProperty('--specular-top', computed.specularTopEdge);
    root.style.setProperty('--specular-bottom', computed.specularBottomEdge);
    root.style.setProperty('--rim-border', computed.rimBorder);
    root.style.setProperty('--glass-sheen', computed.glassSheen);
    root.style.setProperty('--font-family', fontCss);
    root.style.setProperty('--display-font', computed.displayFontCss);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme.background);
    }
  }, [theme, fontCss, effectiveGlassMode, normalizedHz, computed]);

  const value: ThemeContextValue = {
    theme,
    fontCss,
    glassMode: effectiveGlassMode,
    refreshRate: normalizedHz,
    frameIntervalMs,
    springConfig,
    isLockedPack,
    onPrimary: computed.onPrimary,
    accentSafe: computed.accentSafe,
    accentOnBg: computed.accentOnBg,
    ambientStart: computed.ambient.ambientStart,
    ambientEnd: computed.ambient.ambientEnd,
    ambientHighlight: computed.ambient.ambientHighlight,
    ambientTertiary: computed.ambient.ambientTertiary,
    surfaceTint: (hex: string, a = 0.14) => rgba(hex, a),
  };

  return (
    <ThemeContext.Provider value={value}>
      <MotionConfig reducedMotion="user" transition={springConfig}>
        {children}
      </MotionConfig>
    </ThemeContext.Provider>
  );
};
