import React, { useMemo, useState } from 'react';
import { Lock, Search, Star, X } from 'lucide-react';
import { PreferencesMap, ThemeCategory, ThemeDefinition } from '../../types/etcha';
import { useTheme } from '../../theme/ThemeProvider';
import {
  BUILT_IN_THEMES,
  THEME_CATEGORIES,
  buildCustomTheme,
} from '../../theme/themes';
import {
  contrastOn,
  hslToHex,
  normalizeHex,
  rgbToHsl,
  hexToRgb,
  rgba,
} from '../../theme/contrast';

interface ThemeStudioModalProps {
  prefs: PreferencesMap;
  onSelectTheme: (themeId: string) => void;
  onToggleFavorite: (themeId: string) => void;
  onUpdateCustomColors: (primary: string, bg: string) => void;
  onOpenSupporterVault: () => void;
  onClose: () => void;
}

export const ThemeStudioModal: React.FC<ThemeStudioModalProps> = ({
  prefs,
  onSelectTheme,
  onToggleFavorite,
  onUpdateCustomColors,
  onOpenSupporterVault,
  onClose,
}) => {
  const { theme, onPrimary, accentSafe } = useTheme();
  const [activeCat, setActiveCat] = useState<'all' | 'favorites' | 'custom' | ThemeCategory>('all');
  const [query, setQuery] = useState('');

  const [customPrimary, setCustomPrimary] = useState(
    prefs.custom_primary_color || '#C32021'
  );
  const [customBg, setCustomBg] = useState(
    prefs.custom_background_color || '#EBE4D3'
  );
  const [editingTarget, setEditingTarget] = useState<'primary' | 'background'>(
    'primary'
  );

  const isSupporter = prefs.is_supporter === 'true';
  const favorites = useMemo(
    () =>
      new Set(
        (prefs.favorite_themes || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      ),
    [prefs.favorite_themes]
  );

  const filteredThemes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return BUILT_IN_THEMES.filter((t) => {
      if (activeCat === 'favorites' && !favorites.has(t.id)) return false;
      if (
        activeCat !== 'all' &&
        activeCat !== 'favorites' &&
        activeCat !== 'custom' &&
        t.category !== activeCat
      ) {
        return false;
      }
      if (q && !t.name.toLowerCase().includes(q) && !(t.badge || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [activeCat, favorites, query]);

  const activeHex = editingTarget === 'primary' ? customPrimary : customBg;
  const activeHsl = rgbToHsl(hexToRgb(activeHex));
  const customPreview = buildCustomTheme(customPrimary, customBg);

  const handleSliderChange = (hue: number, lightness: number) => {
    const nextHex = hslToHex(hue, Math.max(12, activeHsl.s || 70), lightness);
    if (editingTarget === 'primary') {
      setCustomPrimary(nextHex);
      onUpdateCustomColors(nextHex, customBg);
    } else {
      setCustomBg(nextHex);
      onUpdateCustomColors(customPrimary, nextHex);
    }
  };

  const handlePickTheme = (t: ThemeDefinition) => {
    if (t.isSupporterOnly && !isSupporter) {
      onOpenSupporterVault();
      return;
    }
    onSelectTheme(t.id);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl glass-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between gap-3 border-b px-5 py-4"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <div>
            <h2 className="text-lg font-bold" style={{ color: theme.textPrimary }}>
              Theme Studio
            </h2>
            <p className="text-xs" style={{ color: theme.textSecondary }}>
              47 curated Liquid Glass, Editorial, Elemental & Retro themes + Custom Studio
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Theme Studio"
            className="flex h-10 w-10 items-center justify-center rounded-xl glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search & Category Tabs */}
        <div className="space-y-3 px-5 pt-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2"
              style={{ color: theme.textSecondary }}
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search themes (e.g. Glacier, Volcano, Dracula, Cream)..."
              className="min-h-[40px] w-full rounded-2xl pl-10 pr-4 text-sm glass-subtle"
              style={{ color: theme.textPrimary }}
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {[
              { id: 'all', label: 'All (47)' },
              { id: 'favorites', label: `Favorites (${favorites.size})` },
              { id: 'custom', label: 'Custom Studio' },
              ...THEME_CATEGORIES,
            ].map((cat) => {
              const active = activeCat === cat.id;
              return (
                <button
                  key={cat.id}
                  onClick={() => setActiveCat(cat.id as typeof activeCat)}
                  className="min-h-[34px] shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                  style={{
                    backgroundColor: active ? theme.primary : rgba(theme.border, 0.08),
                    color: active ? onPrimary : theme.textPrimary,
                  }}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeCat === 'custom' ? (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <button
                  onClick={() => setEditingTarget('primary')}
                  className="rounded-2xl p-4 text-left glass-subtle"
                  style={{
                    border: `2px solid ${
                      editingTarget === 'primary' ? theme.primary : 'transparent'
                    }`,
                  }}
                >
                  <p className="text-xs font-semibold" style={{ color: theme.textSecondary }}>
                    Primary Accent
                  </p>
                  <div className="mt-2 flex items-center gap-2.5">
                    <span
                      className="h-8 w-8 rounded-xl border"
                      style={{ backgroundColor: customPrimary, borderColor: theme.border }}
                    />
                    <input
                      type="text"
                      value={customPrimary}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCustomPrimary(v);
                        if (/^#[0-9a-fA-F]{6}$/.test(v)) {
                          onUpdateCustomColors(v, customBg);
                        }
                      }}
                      className="w-28 rounded-xl px-2.5 py-1.5 text-sm font-mono glass-subtle"
                      style={{ color: theme.textPrimary }}
                    />
                  </div>
                </button>

                <button
                  onClick={() => setEditingTarget('background')}
                  className="rounded-2xl p-4 text-left glass-subtle"
                  style={{
                    border: `2px solid ${
                      editingTarget === 'background' ? theme.primary : 'transparent'
                    }`,
                  }}
                >
                  <p className="text-xs font-semibold" style={{ color: theme.textSecondary }}>
                    Canvas Background
                  </p>
                  <div className="mt-2 flex items-center gap-2.5">
                    <span
                      className="h-8 w-8 rounded-xl border"
                      style={{ backgroundColor: customBg, borderColor: theme.border }}
                    />
                    <input
                      type="text"
                      value={customBg}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCustomBg(v);
                        if (/^#[0-9a-fA-F]{6}$/.test(v)) {
                          onUpdateCustomColors(customPrimary, v);
                        }
                      }}
                      className="w-28 rounded-xl px-2.5 py-1.5 text-sm font-mono glass-subtle"
                      style={{ color: theme.textPrimary }}
                    />
                  </div>
                </button>
              </div>

              {/* Hue & Brightness Sliders */}
              <div className="space-y-4 rounded-2xl p-4 glass-subtle">
                <div>
                  <div className="flex justify-between text-xs font-semibold" style={{ color: theme.textPrimary }}>
                    <span>Hue ({editingTarget === 'primary' ? 'Accent' : 'Background'})</span>
                    <span className="tabular-nums">{activeHsl.h}°</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={359}
                    value={activeHsl.h}
                    onChange={(e) =>
                      handleSliderChange(Number(e.target.value), activeHsl.l)
                    }
                    className="mt-2 w-full accent-current"
                    style={{ color: theme.primary }}
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs font-semibold" style={{ color: theme.textPrimary }}>
                    <span>Brightness</span>
                    <span className="tabular-nums">{activeHsl.l}%</span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={96}
                    value={activeHsl.l}
                    onChange={(e) =>
                      handleSliderChange(activeHsl.h, Number(e.target.value))
                    }
                    className="mt-2 w-full accent-current"
                    style={{ color: theme.primary }}
                  />
                </div>
              </div>

              {/* Live Preview + Apply */}
              <div
                className="flex items-center justify-between gap-4 rounded-2xl p-5"
                style={{
                  backgroundColor: customPreview.background,
                  border: `1px solid ${customPreview.border}`,
                  color: customPreview.textPrimary,
                }}
              >
                <div>
                  <p className="text-sm font-bold">Custom Studio Preview</p>
                  <p className="text-xs" style={{ color: customPreview.textSecondary }}>
                    WCAG auto-contrasted surfaces & borders
                  </p>
                </div>
                <button
                  onClick={() => {
                    onUpdateCustomColors(
                      normalizeHex(customPrimary, '#C32021'),
                      normalizeHex(customBg, '#EBE4D3')
                    );
                    onSelectTheme('custom');
                  }}
                  className="rounded-xl px-4 py-2 text-xs font-bold"
                  style={{
                    backgroundColor: customPreview.primary,
                    color: contrastOn(customPreview.primary),
                  }}
                >
                  Apply Custom Theme
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredThemes.map((t) => {
                const selected = prefs.selected_theme === t.id;
                const locked = Boolean(t.isSupporterOnly && !isSupporter);
                const isFav = favorites.has(t.id);

                return (
                  <div
                    key={t.id}
                    className="relative flex flex-col justify-between rounded-2xl p-3.5 transition-transform hover:scale-[1.01]"
                    style={{
                      backgroundColor: t.background,
                      border: `${selected ? 2.5 : 1}px solid ${
                        selected ? t.primary : t.border
                      }`,
                      color: t.textPrimary,
                    }}
                  >
                    <button
                      onClick={() => handlePickTheme(t)}
                      className="flex flex-col items-start text-left w-full"
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="truncate text-sm font-bold">{t.name}</span>
                        {locked && <Lock className="h-3.5 w-3.5 shrink-0 opacity-80" />}
                      </div>

                      <div className="mt-2.5 flex w-full items-center justify-between gap-2">
                        <div
                          className="flex flex-1 items-center gap-1.5 rounded-xl p-2"
                          style={{
                            backgroundColor: t.card,
                            border: `1px solid ${rgba(t.border, 0.35)}`,
                          }}
                        >
                          <span
                            className="h-4 w-4 rounded-full"
                            style={{ backgroundColor: t.primary }}
                          />
                          <span
                            className="h-2.5 flex-1 rounded-full"
                            style={{ backgroundColor: rgba(t.textPrimary, 0.25) }}
                          />
                        </div>
                        {t.badge && (
                          <span
                            className="text-[10px] font-bold tracking-wide"
                            style={{ color: t.textSecondary }}
                          >
                            {t.badge}
                          </span>
                        )}
                      </div>
                    </button>

                    <div className="mt-2.5 flex items-center justify-between">
                      <span className="text-[11px]" style={{ color: t.textSecondary }}>
                        {selected ? 'Active' : t.isGlass ? 'Liquid Glass' : t.isDark ? 'Dark' : 'Light'}
                      </span>
                      <button
                        onClick={() => onToggleFavorite(t.id)}
                        aria-label={`Favorite ${t.name}`}
                        className="flex h-7 w-7 items-center justify-center rounded-lg"
                      >
                        <Star
                          className="h-4 w-4"
                          fill={isFav ? t.primary : 'none'}
                          style={{ color: isFav ? t.primary : t.textSecondary }}
                        />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {!isSupporter && (
          <div
            className="flex items-center justify-between gap-3 border-t px-5 py-3"
            style={{ borderColor: rgba(theme.border, 0.16) }}
          >
            <p className="text-xs" style={{ color: accentSafe }}>
              Unlock 14 VIP Luxury, Retro Terminal & Cosmic themes in the Supporter Vault.
            </p>
            <button
              onClick={onOpenSupporterVault}
              className="shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-bold"
              style={{ backgroundColor: theme.primary, color: onPrimary }}
            >
              Open Vault
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
