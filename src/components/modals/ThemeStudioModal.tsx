import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Lock,
  RotateCcw,
  Search,
  Star,
  X,
} from 'lucide-react';
import {
  AnimationRefreshRate,
  CellShape,
  CheckmarkStyle,
  FontKey,
  GlassRenderMode,
  PreferencesMap,
  ThemeCategory,
  ThemeDefinition,
} from '../../types/etcha';
import { useTheme } from '../../theme/ThemeProvider';
import {
  BUILT_IN_THEMES,
  THEME_CATEGORIES,
  buildCustomTheme,
  resolveTheme,
} from '../../theme/themes';
import { AIZEN_PACK_ASSETS } from '../../theme/packAssets';
import {
  contrastOn,
  hslToHex,
  normalizeHex,
  rgbToHsl,
  hexToRgb,
  rgba,
} from '../../theme/contrast';
import { ScopedThemePreview } from './ScopedThemePreview';

interface ThemeStudioModalProps {
  prefs: PreferencesMap;
  onSelectTheme: (themeId: string) => void;
  onUpdateGlassMode: (mode: GlassRenderMode) => void;
  onUpdateRefreshRate: (hz: AnimationRefreshRate) => void;
  onUpdateTabOrder: (orderCsv: string) => void;
  onToggleFavorite: (themeId: string) => void;
  onUpdateCustomColors: (primary: string, bg: string) => void;
  onOpenSupporterVault: () => void;
  onClose: () => void;
}

type StudioTabId = 'all' | 'favorites' | 'custom' | ThemeCategory;

const DEFAULT_TAB_IDS: StudioTabId[] = [
  'all',
  'aizens_touch',
  'favorites',
  'custom',
  'light',
  'dark',
  'glass',
  'elemental',
  'retro',
  'vip',
];

export const ThemeStudioModal: React.FC<ThemeStudioModalProps> = ({
  prefs,
  onSelectTheme,
  onUpdateGlassMode,
  onUpdateRefreshRate,
  onUpdateTabOrder,
  onToggleFavorite,
  onUpdateCustomColors,
  onOpenSupporterVault,
  onClose,
}) => {
  const { theme, onPrimary, accentSafe, refreshRate } = useTheme();
  const [activeCat, setActiveCat] = useState<StudioTabId>('all');
  const [query, setQuery] = useState('');
  const [previewThemeId, setPreviewThemeId] = useState<string>(prefs.selected_theme);
  const [isReorderingTabs, setIsReorderingTabs] = useState(false);
  const [draggedTabId, setDraggedTabId] = useState<StudioTabId | null>(null);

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

  const orderedTabIds = useMemo<StudioTabId[]>(() => {
    const raw = (prefs.theme_tab_order || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean) as StudioTabId[];
    const validSet = new Set<StudioTabId>(DEFAULT_TAB_IDS);
    const merged: StudioTabId[] = [];
    for (const id of raw) {
      if (validSet.has(id) && !merged.includes(id)) {
        merged.push(id);
      }
    }
    for (const id of DEFAULT_TAB_IDS) {
      if (!merged.includes(id)) merged.push(id);
    }
    return merged;
  }, [prefs.theme_tab_order]);

  const tabMetaMap = useMemo(() => {
    const map: Record<StudioTabId, string> = {
      all: `All (${BUILT_IN_THEMES.length})`,
      favorites: `Favorites (${favorites.size})`,
      custom: 'Custom Studio',
      aizens_touch: "Aizen's touch",
      light: 'Light & Editorial',
      dark: 'Dark & Deep',
      glass: 'Glass & Liquid',
      elemental: 'Frozen & Volcano',
      retro: 'Retro & Terminal',
      vip: 'Supporter VIP Luxury',
    };
    for (const c of THEME_CATEGORIES) {
      map[c.id] = c.label;
    }
    return map;
  }, [favorites.size]);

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
      if (
        q &&
        !t.name.toLowerCase().includes(q) &&
        !(t.badge || '').toLowerCase().includes(q) &&
        !(t.packSummary || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [activeCat, favorites, query]);

  const activeHex = editingTarget === 'primary' ? customPrimary : customBg;
  const activeHsl = rgbToHsl(hexToRgb(activeHex));
  const customPreview = buildCustomTheme(customPrimary, customBg);

  const previewTheme = useMemo(
    () => resolveTheme(previewThemeId, customPrimary, customBg),
    [previewThemeId, customPrimary, customBg]
  );
  const previewIsActive = prefs.selected_theme === previewTheme.id;
  const previewLocked = Boolean(previewTheme.isSupporterOnly && !isSupporter);

  const currentGlassMode = (prefs.glass_render_mode || 'auto') as GlassRenderMode;
  const currentFontKey = (prefs.selected_font || 'space_grotesk') as FontKey;
  const currentCellShape = (prefs.calendar_cell_shape || 'rounded_square') as CellShape;
  const currentCheckmark = (prefs.checkmark_style || 'tick') as CheckmarkStyle;

  const moveTab = (id: StudioTabId, delta: -1 | 1) => {
    const idx = orderedTabIds.indexOf(id);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= orderedTabIds.length) return;
    const copy = [...orderedTabIds];
    const [removed] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, removed);
    onUpdateTabOrder(copy.join(','));
  };

  const handleTabDrop = (targetId: StudioTabId) => {
    if (!draggedTabId || draggedTabId === targetId) return;
    const fromIdx = orderedTabIds.indexOf(draggedTabId);
    const toIdx = orderedTabIds.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const copy = [...orderedTabIds];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    onUpdateTabOrder(copy.join(','));
    setDraggedTabId(null);
  };

  const handleSliderChange = (hue: number, lightness: number) => {
    const nextHex = hslToHex(hue, Math.max(12, activeHsl.s || 70), lightness);
    if (editingTarget === 'primary') {
      setCustomPrimary(nextHex);
    } else {
      setCustomBg(nextHex);
    }
    setPreviewThemeId('custom');
  };

  const handleApplyTheme = (t: ThemeDefinition) => {
    if (t.isSupporterOnly && !isSupporter) {
      onOpenSupporterVault();
      return;
    }
    if (t.id === 'custom') {
      onUpdateCustomColors(
        normalizeHex(customPrimary, '#C32021'),
        normalizeHex(customBg, '#EBE4D3')
      );
    }
    onSelectTheme(t.id);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2.5 sm:p-5 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 12 }}
        className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl glass-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Studio Workspace Header */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <div>
            <h2 className="text-lg font-bold" style={{ color: theme.textPrimary }}>
              Theme Studio
            </h2>
            <p className="text-xs" style={{ color: theme.textSecondary }}>
              {BUILT_IN_THEMES.length} themes · Inspect live components before applying · {refreshRate}Hz optics
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* 60Hz / 100Hz / 120Hz Cadence Toggle */}
            <div
              className="flex items-center gap-0.5 rounded-xl p-1 glass-subtle"
              aria-label="Animation Refresh Rate"
            >
              {(['60', '100', '120'] as AnimationRefreshRate[]).map((hz) => {
                const active = refreshRate === hz;
                return (
                  <button
                    key={hz}
                    onClick={() => onUpdateRefreshRate(hz)}
                    className="relative min-h-[30px] shrink-0 rounded-lg px-2 py-1 text-[11px] font-bold tabular-nums whitespace-nowrap transition-colors"
                    style={{
                      color: active ? onPrimary : theme.textSecondary,
                    }}
                  >
                    {active && (
                      <motion.span
                        layoutId="studio_hz_pill"
                        className="absolute inset-0 rounded-lg"
                        style={{ backgroundColor: theme.primary }}
                      />
                    )}
                    <span className="relative z-10">{hz}Hz</span>
                  </button>
                );
              })}
            </div>

            {/* Global Glass Mode Switch */}
            <div className="flex items-center gap-0.5 rounded-xl p-1 glass-subtle">
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'optical', label: 'Actual Glass' },
                  { id: 'blur', label: 'CSS Blur' },
                ] as { id: GlassRenderMode; label: string }[]
              ).map((opt) => {
                const active = currentGlassMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    onClick={() => onUpdateGlassMode(opt.id)}
                    className="relative min-h-[30px] shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors"
                    style={{
                      color: active ? onPrimary : theme.textSecondary,
                    }}
                  >
                    {active && (
                      <motion.span
                        layoutId="studio_glass_pill"
                        className="absolute inset-0 rounded-lg"
                        style={{ backgroundColor: theme.primary }}
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              onClick={onClose}
              aria-label="Close Theme Studio"
              className="flex h-9 w-9 items-center justify-center rounded-xl glass-subtle transition-transform active:scale-90"
              style={{ color: theme.textPrimary }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Two-Column Creative Workspace Body */}
        <div className="flex-1 overflow-y-auto lg:grid lg:grid-cols-12 lg:overflow-hidden">
          {/* LEFT STAGE: Isolated Scoped Live Preview */}
          <div
            className="border-b p-4 sm:p-5 lg:col-span-5 lg:border-b-0 lg:border-r lg:overflow-y-auto"
            style={{ borderColor: rgba(theme.border, 0.14) }}
          >
            <ScopedThemePreview
              theme={previewTheme}
              fontKey={currentFontKey}
              glassRenderMode={currentGlassMode}
              refreshRate={refreshRate}
              cellShape={currentCellShape}
              checkmarkStyle={currentCheckmark}
              isApplied={previewIsActive}
              isLocked={previewLocked}
              onApply={() => handleApplyTheme(previewTheme)}
            />
          </div>

          {/* RIGHT BROWSER: Search, Reorderable Tabs, Cards & Custom Studio */}
          <div className="flex flex-col lg:col-span-7 lg:overflow-hidden">
            {/* Search + Reorderable Category Tabs */}
            <div className="space-y-2.5 px-4 pt-4 sm:px-5">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2"
                    style={{ color: theme.textSecondary }}
                  />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search themes (FrostXGlass, Melt, Rain, Mercury, Prism)..."
                    className="theme-input min-h-[38px] w-full rounded-2xl pl-10 pr-4 text-sm"
                    style={{ color: theme.textPrimary }}
                  />
                </div>

                <motion.button
                  whileTap={{ scale: 0.95 }}
                  onClick={() => setIsReorderingTabs((v) => !v)}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap glass-subtle"
                  style={{
                    backgroundColor: isReorderingTabs ? theme.primary : undefined,
                    color: isReorderingTabs ? onPrimary : theme.textPrimary,
                  }}
                  title="Reorder category tabs"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>{isReorderingTabs ? 'Done' : 'Swap Tabs'}</span>
                </motion.button>

                {isReorderingTabs && (
                  <motion.button
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    whileTap={{ scale: 0.94 }}
                    onClick={() => onUpdateTabOrder(DEFAULT_TAB_IDS.join(','))}
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap glass-subtle"
                    style={{ color: accentSafe }}
                    title="Reset default tab order"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Reset</span>
                  </motion.button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {orderedTabIds.map((id, idx) => {
                  const active = activeCat === id;
                  const isDragging = draggedTabId === id;
                  return (
                    <motion.div
                      key={id}
                      layout
                      draggable
                      onDragStart={() => setDraggedTabId(id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => handleTabDrop(id)}
                      onDragEnd={() => setDraggedTabId(null)}
                      className={`relative flex shrink-0 items-center rounded-xl transition-opacity ${
                        isDragging ? 'opacity-45' : 'opacity-100'
                      }`}
                      style={{
                        backgroundColor: active
                          ? theme.primary
                          : rgba(theme.border, 0.08),
                        color: active ? onPrimary : theme.textPrimary,
                      }}
                    >
                      {isReorderingTabs && idx > 0 && (
                        <button
                          onClick={() => moveTab(id, -1)}
                          aria-label={`Move ${tabMetaMap[id]} left`}
                          className="flex h-8 w-6 items-center justify-center opacity-80 hover:opacity-100"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                      )}

                      <button
                        onClick={() => {
                          setActiveCat(id);
                          if (id === 'custom') setPreviewThemeId('custom');
                        }}
                        className="min-h-[34px] shrink-0 px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                      >
                        {tabMetaMap[id]}
                      </button>

                      {isReorderingTabs && idx < orderedTabIds.length - 1 && (
                        <button
                          onClick={() => moveTab(id, 1)}
                          aria-label={`Move ${tabMetaMap[id]} right`}
                          className="flex h-8 w-6 items-center justify-center opacity-80 hover:opacity-100"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </motion.div>
                  );
                })}
              </div>
            </div>

            {/* Catalog Body */}
            <div className="p-4 sm:p-5 lg:flex-1 lg:overflow-y-auto">
              <AnimatePresence mode="wait">
                {activeCat === 'custom' ? (
                  <motion.div
                    key="custom_studio"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="space-y-4"
                  >
                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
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
                              setCustomPrimary(e.target.value);
                              setPreviewThemeId('custom');
                            }}
                            className="theme-input w-28 rounded-xl px-2.5 py-1.5 text-sm font-mono"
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
                              setCustomBg(e.target.value);
                              setPreviewThemeId('custom');
                            }}
                            className="theme-input w-28 rounded-xl px-2.5 py-1.5 text-sm font-mono"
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

                    <div
                      className="flex items-center justify-between gap-4 rounded-2xl p-4"
                      style={{
                        backgroundColor: customPreview.background,
                        border: `1px solid ${customPreview.border}`,
                        color: customPreview.textPrimary,
                      }}
                    >
                      <div>
                        <p className="text-sm font-bold">Custom Studio</p>
                        <p className="text-xs" style={{ color: customPreview.textSecondary }}>
                          WCAG auto-contrasted surfaces &amp; live previewed on left
                        </p>
                      </div>
                      <motion.button
                        whileTap={{ scale: 0.95 }}
                        onClick={() => handleApplyTheme(customPreview)}
                        className="rounded-xl px-4 py-2 text-xs font-bold"
                        style={{
                          backgroundColor: customPreview.primary,
                          color: contrastOn(customPreview.primary),
                        }}
                      >
                        Apply Custom Theme
                      </motion.button>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key={activeCat}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    className="space-y-3"
                  >
                    {activeCat === 'aizens_touch' && (
                      <p className="px-0.5 text-xs" style={{ color: theme.textSecondary }}>
                        Click any pack to inspect its full material world in the live preview. Applying remains explicit so browsing never disrupts your workspace.
                      </p>
                    )}

                    {filteredThemes.length === 0 ? (
                      <div className="rounded-2xl p-8 text-center glass-subtle">
                        <p className="text-sm" style={{ color: theme.textSecondary }}>
                          No themes match &ldquo;{query}&rdquo;.
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {filteredThemes.map((t, idx) => {
                          const selected = prefs.selected_theme === t.id;
                          const previewing = previewThemeId === t.id;
                          const locked = Boolean(t.isSupporterOnly && !isSupporter);
                          const isFav = favorites.has(t.id);
                          const isPack = t.category === 'aizens_touch';
                          const packAsset = AIZEN_PACK_ASSETS[t.id];

                          return (
                            <motion.div
                              key={t.id}
                              initial={{ opacity: 0, y: 8 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: Math.min(idx * 0.012, 0.18) }}
                              whileHover={{ y: -2, scale: 1.01 }}
                              whileTap={{ scale: 0.985 }}
                              className="relative flex flex-col justify-between overflow-hidden rounded-2xl p-3.5"
                              style={{
                                backgroundColor: t.background,
                                border: `${selected || previewing ? 2 : 1}px solid ${
                                  previewing
                                    ? t.primary
                                    : selected
                                    ? rgba(t.primary, 0.72)
                                    : t.border
                                }`,
                                color: t.textPrimary,
                              }}
                            >
                              {packAsset?.textureSvg && (
                                <div
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-0 opacity-40"
                                  style={{
                                    backgroundImage: `url("${packAsset.textureSvg}")`,
                                    backgroundRepeat: 'repeat',
                                  }}
                                />
                              )}

                              <button
                                type="button"
                                onClick={() => setPreviewThemeId(t.id)}
                                onDoubleClick={() => handleApplyTheme(t)}
                                className="relative z-10 flex w-full flex-col items-start text-left"
                              >
                                <div className="flex w-full items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    {packAsset?.iconSvg && (
                                      <img
                                        src={packAsset.iconSvg}
                                        alt=""
                                        className="h-4 w-4 shrink-0 object-contain"
                                      />
                                    )}
                                    <span
                                      className="truncate text-sm font-bold"
                                      style={{
                                        fontFamily: t.displayFont
                                          ? `${t.displayFont}, inherit`
                                          : undefined,
                                      }}
                                    >
                                      {t.name}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {previewing && (
                                      <Eye className="h-3.5 w-3.5" style={{ color: t.primary }} />
                                    )}
                                    {locked && <Lock className="h-3.5 w-3.5 opacity-80" />}
                                  </div>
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

                                {isPack && t.packSummary && (
                                  <p
                                    className="mt-2 line-clamp-2 text-[11px] leading-snug"
                                    style={{ color: t.textSecondary }}
                                  >
                                    {t.packSummary}
                                  </p>
                                )}
                              </button>

                              <div className="relative z-10 mt-2.5 flex items-center justify-between gap-2">
                                <span className="text-[11px] font-medium" style={{ color: t.textSecondary }}>
                                  {selected
                                    ? 'Active'
                                    : previewing
                                    ? 'In Preview'
                                    : isPack
                                    ? 'Complete Pack'
                                    : t.isGlass
                                    ? 'Liquid Glass'
                                    : t.isDark
                                    ? 'Dark'
                                    : 'Light'}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  {previewing && !selected && (
                                    <button
                                      type="button"
                                      onClick={() => handleApplyTheme(t)}
                                      className="inline-flex min-h-[26px] items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold"
                                      style={{
                                        backgroundColor: t.primary,
                                        color: contrastOn(t.primary),
                                      }}
                                    >
                                      {locked ? (
                                        <>
                                          <Lock className="h-3 w-3" />
                                          <span>Unlock</span>
                                        </>
                                      ) : (
                                        <>
                                          <Check className="h-3 w-3" />
                                          <span>Apply</span>
                                        </>
                                      )}
                                    </button>
                                  )}
                                  <button
                                    type="button"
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
                            </motion.div>
                          );
                        })}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {!isSupporter && (
          <div
            className="flex items-center justify-between gap-3 border-t px-4 py-3 sm:px-5"
            style={{ borderColor: rgba(theme.border, 0.16) }}
          >
            <p className="text-xs" style={{ color: accentSafe }}>
              Unlock 14 VIP Luxury, Retro Terminal &amp; Cosmic themes in the Supporter Vault.
            </p>
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={onOpenSupporterVault}
              className="theme-cta shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-bold"
            >
              Open Vault
            </motion.button>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
};
