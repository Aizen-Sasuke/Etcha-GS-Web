import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { FontKey, ThemeDefinition } from '../types/etcha';
import { accentOnSurface, contrastOn, mixColors, rgba } from './contrast';
import { FONT_DEFINITIONS, resolveAmbientColors, resolveTheme } from './themes';

interface ThemeContextValue {
  theme: ThemeDefinition;
  fontCss: string;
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
  children: React.ReactNode;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({
  themeId,
  customPrimary,
  customBackground,
  fontKey,
  children,
}) => {
  const theme = useMemo(
    () => resolveTheme(themeId, customPrimary, customBackground),
    [themeId, customPrimary, customBackground]
  );

  const fontCss = useMemo(() => {
    return (
      FONT_DEFINITIONS.find((f) => f.id === fontKey)?.cssFamily ??
      FONT_DEFINITIONS[0].cssFamily
    );
  }, [fontKey]);

  const computed = useMemo(() => {
    const onPrimary = contrastOn(theme.primary);
    const accentSafe = accentOnSurface(theme.primary, theme.card, theme.textPrimary, 4.5);
    const accentOnBg = accentOnSurface(theme.primary, theme.background, theme.textPrimary, 4.5);
    const ambient = resolveAmbientColors(theme);

    const cardAlpha = theme.isGlass
      ? theme.alpha ?? 0.62
      : theme.isDark
      ? 0.84
      : 0.84;
    const elevatedAlpha = theme.isGlass
      ? Math.min(0.84, (theme.alpha ?? 0.62) + 0.16)
      : theme.isDark
      ? 0.92
      : 0.92;
    const dockAlpha = theme.isGlass ? 0.72 : 0.86;
    const modalAlpha = theme.isGlass ? 0.86 : 0.94;

    const elevatedBase = theme.isDark
      ? mixColors(theme.card, '#FFFFFF', 0.06)
      : mixColors(theme.card, '#FFFFFF', 0.35);

    const glassCardBg = rgba(theme.card, cardAlpha);
    const glassElevatedBg = rgba(elevatedBase, elevatedAlpha);
    const glassSubtleBg = theme.isDark
      ? rgba('#FFFFFF', 0.06)
      : rgba(theme.border, 0.075);
    const glassDockBg = rgba(theme.isDark ? theme.card : theme.background, dockAlpha);
    const glassModalBg = rgba(theme.isDark ? theme.card : theme.background, modalAlpha);

    const specularTopEdge = theme.isDark
      ? rgba('#FFFFFF', theme.isGlass ? 0.34 : 0.18)
      : rgba('#FFFFFF', theme.isGlass ? 0.85 : 0.68);
    const specularBottomEdge = theme.isDark
      ? rgba(theme.border, 0.45)
      : rgba(theme.border, 0.2);

    const rimBorder = rgba(theme.border, theme.isGlass ? 0.38 : 0.24);
    const glassSheen = theme.isDark
      ? rgba('#FFFFFF', theme.isGlass ? 0.09 : 0.05)
      : rgba('#FFFFFF', theme.isGlass ? 0.35 : 0.22);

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
    };
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme.isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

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

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme.background);
    }
  }, [theme, fontCss, computed]);

  const value: ThemeContextValue = {
    theme,
    fontCss,
    onPrimary: computed.onPrimary,
    accentSafe: computed.accentSafe,
    accentOnBg: computed.accentOnBg,
    ambientStart: computed.ambient.ambientStart,
    ambientEnd: computed.ambient.ambientEnd,
    ambientHighlight: computed.ambient.ambientHighlight,
    ambientTertiary: computed.ambient.ambientTertiary,
    surfaceTint: (hex: string, a = 0.14) => rgba(hex, a),
  };

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};
