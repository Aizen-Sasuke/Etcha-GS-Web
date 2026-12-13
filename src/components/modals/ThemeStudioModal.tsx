import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Flame,
  Lock,
  RotateCcw,
  Search,
  Star,
  X,
} from 'lucide-react';
import {
  AnimationRefreshRate,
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
  const { theme, onPrimary, accentSafe, glassMode, refreshRate } = useTheme();
  const [activeCat, setActiveCat] = useState<StudioTabId>('all');
  const [query, setQuery] = useState('');
  const [previewThemeId, setPreviewThemeId] = useState<string>(prefs.selected_theme);
  const [previewCells, setPreviewCells] = useState<boolean[]>([true, true, false, true, true]);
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
  const previewPackAsset = AIZEN_PACK_ASSETS[previewTheme.id];
  const previewIsActive = prefs.selected_theme === previewTheme.id;
  const previewLocked = Boolean(previewTheme.isSupporterOnly && !isSupporter);
  const previewOnPrimary = contrastOn(previewTheme.primary);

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
      onUpdateCustomColors(nextHex, customBg);
    } else {
      setCustomBg(nextHex);
      onUpdateCustomColors(customPrimary, nextHex);
    }
    setPreviewThemeId('custom');
  };

  const handlePickTheme = (t: ThemeDefinition) => {
    setPreviewThemeId(t.id);
    if (t.isSupporterOnly && !isSupporter) {
      onOpenSupporterVault();
      return;
    }
    onSelectTheme(t.id);
  };

  const previewClipPath =
    previewTheme.id === 'frost_x_glass'
      ? 'polygon(12px 0, calc(100% - 12px) 0, 100% 12px, 100% calc(100% - 12px), calc(100% - 12px) 100%, 12px 100%, 0 calc(100% - 12px), 0 12px)'
      : previewTheme.id === 'bioluminescent_abyss'
      ? 'polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px)'
      : previewTheme.id === 'obsidian_magma'
      ? 'polygon(8px 0, calc(100% - 16px) 0, 100% 16px, 100% calc(100% - 8px), calc(100% - 8px) 100%, 16px 100%, 0 calc(100% - 16px), 0 8px)'
      : previewTheme.id === 'holographic_prism'
      ? 'polygon(14px 0, calc(100% - 14px) 0, 100% 14px, 100% calc(100% - 14px), calc(100% - 14px) 100%, 14px 100%, 0 calc(100% - 14px), 0 14px)'
      : undefined;

  const previewRadius =
    previewTheme.id === 'summer_melt'
      ? '20px 24px 32px 26px'
      : previewTheme.id === 'liquid_mercury'
      ? '26px 10px 26px 10px'
      : previewTheme.id === 'sakura_twilight'
      ? '26px 6px 26px 6px'
      : previewClipPath
      ? '4px'
      : '16px';

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 14 }}
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl glass-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <div>
            <h2 className="text-lg font-bold" style={{ color: theme.textPrimary }}>
              Theme Studio
            </h2>
            <p className="text-xs" style={{ color: theme.textSecondary }}>
              {BUILT_IN_THEMES.length} themes · Preview live, reorder tabs &amp; tune {refreshRate}Hz optics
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
                const currentMode = (prefs.glass_render_mode || 'auto') as GlassRenderMode;
                const active = currentMode === opt.id;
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

        {/* Pinned Interactive Live Mini App Preview Bar */}
        <div
          className="border-b px-5 py-3"
          style={{ borderColor: rgba(theme.border, 0.14) }}
        >
          <motion.div
            key={previewTheme.id}
            initial={{ opacity: 0.75, scale: 0.99 }}
            animate={{ opacity: 1, scale: 1 }}
            className="relative overflow-hidden rounded-2xl p-3 sm:p-3.5"
            style={{
              background: `linear-gradient(135deg, ${previewTheme.ambientStart || previewTheme.background} 0%, ${previewTheme.ambientEnd || previewTheme.background} 100%)`,
              border: `1px solid ${rgba(previewTheme.border, 0.35)}`,
              color: previewTheme.textPrimary,
            }}
          >
            {previewPackAsset?.textureSvg && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-60"
                style={{
                  backgroundImage: `url("${previewPackAsset.textureSvg}")`,
                  backgroundRepeat: 'repeat',
                }}
              />
            )}

            <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              {/* Mini Habit Card Replica */}
              <div
                className="flex flex-1 items-center justify-between gap-3 px-3.5 py-2.5"
                style={{
                  backgroundColor: rgba(
                    previewTheme.card,
                    glassMode === 'optical' ? 0.56 : 0.78
                  ),
                  backdropFilter:
                    glassMode === 'optical' ? 'saturate(150%)' : 'blur(12px)',
                  border: `1px solid ${rgba(previewTheme.border, 0.3)}`,
                  borderRadius: previewRadius,
                  clipPath: previewClipPath,
                }}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {previewPackAsset?.iconSvg ? (
                    <img
                      src={previewPackAsset.iconSvg}
                      alt=""
                      className="h-7 w-7 shrink-0 object-contain"
                    />
                  ) : (
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
                      style={{
                        backgroundColor: previewTheme.primary,
                        color: previewOnPrimary,
                      }}
                    >
                      <Flame className="h-3.5 w-3.5" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <p
                      className="truncate text-xs font-bold sm:text-sm"
                      style={{
                        fontFamily: previewTheme.displayFont
                          ? `${previewTheme.displayFont}, inherit`
                          : undefined,
                      }}
                    >
                      {previewTheme.name}
                    </p>
                    <p
                      className="truncate text-[11px]"
                      style={{ color: previewTheme.textSecondary }}
                    >
                      {previewTheme.category === 'aizens_touch'
                        ? previewTheme.packSummary || 'Complete Optical Glass Pack'
                        : `${previewTheme.isDark ? 'Dark' : 'Light'} · ${
                            glassMode === 'optical' ? 'Actual Glass' : 'CSS Blur'
                          }`}
                    </p>
                  </div>
                </div>

                {/* Interactive Mini Day Tiles inside Preview */}
                <div className="flex items-center gap-1.5 shrink-0">
                  {previewCells.map((done, i) => (
                    <motion.button
                      key={i}
                      whileHover={{ scale: 1.12 }}
                      whileTap={{ scale: 0.86 }}
                      onClick={() =>
                        setPreviewCells((prev) =>
                          prev.map((v, idx) => (idx === i ? !v : v))
                        )
                      }
                      title="Tap to test check-in animation"
                      className="flex h-7 w-7 items-center justify-center text-[10px] font-bold transition-colors"
                      style={{
                        borderRadius:
                          previewTheme.packCellShape === 'mercury_orb' ||
                          previewTheme.packCellShape === 'raindrop'
                            ? '9999px'
                            : previewTheme.packCellShape === 'melting_blob'
                            ? '9px 11px 14px 10px'
                            : '7px',
                        backgroundColor: done
                          ? previewTheme.primary
                          : rgba(previewTheme.border, 0.14),
                        color: done ? previewOnPrimary : previewTheme.textPrimary,
                        border: `1px solid ${rgba(previewTheme.border, 0.25)}`,
                      }}
                    >
                      {done ? <Check className="h-3.5 w-3.5 stroke-[2.75]" /> : i + 12}
                    </motion.button>
                  ))}
                </div>
              </div>

              {/* Preview Apply Bar CTA */}
              <div className="flex shrink-0 items-center justify-end gap-2">
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  onClick={() => handlePickTheme(previewTheme)}
                  disabled={previewIsActive}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold whitespace-nowrap shadow-sm disabled:opacity-75"
                  style={{
                    backgroundColor: previewTheme.primary,
                    color: previewOnPrimary,
                  }}
                >
                  {previewLocked ? (
                    <>
                      <Lock className="h-3.5 w-3.5" />
                      <span>Unlock Pack</span>
                    </>
                  ) : previewIsActive ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Applied</span>
                    </>
                  ) : (
                    <span>Apply Theme</span>
                  )}
                </motion.button>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Search + Reorderable Category Tabs */}
        <div className="space-y-2.5 px-5 pt-3.5">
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
                placeholder="Search 56 themes (e.g. FrostXGlass, Rain, Melt, Mercury, Prism)..."
                className="min-h-[38px] w-full rounded-2xl pl-10 pr-4 text-sm glass-subtle"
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
                    onClick={() => setActiveCat(id)}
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

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          <AnimatePresence mode="wait">
            {activeCat === 'custom' ? (
              <motion.div
                key="custom_studio"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-5"
              >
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
                      WCAG auto-contrasted surfaces &amp; borders
                    </p>
                  </div>
                  <motion.button
                    whileTap={{ scale: 0.95 }}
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
                  <p className="px-1 text-xs" style={{ color: theme.textSecondary }}>
                    Complete non-customizable optical glass packs — each locks in unique sculpted box silhouettes, downloaded open-source textures, custom calendar tiles, and typography.
                  </p>
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
                        transition={{ delay: Math.min(idx * 0.014, 0.22) }}
                        whileHover={{ y: -3, scale: 1.015 }}
                        whileTap={{ scale: 0.98 }}
                        onMouseEnter={() => setPreviewThemeId(t.id)}
                        onFocus={() => setPreviewThemeId(t.id)}
                        className="relative flex flex-col justify-between overflow-hidden rounded-2xl p-3.5"
                        style={{
                          backgroundColor: t.background,
                          border: `${selected || previewing ? 2.5 : 1}px solid ${
                            selected
                              ? t.primary
                              : previewing
                              ? rgba(t.primary, 0.65)
                              : t.border
                          }`,
                          color: t.textPrimary,
                        }}
                      >
                        {packAsset?.textureSvg && (
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 opacity-45"
                            style={{
                              backgroundImage: `url("${packAsset.textureSvg}")`,
                              backgroundRepeat: 'repeat',
                            }}
                          />
                        )}

                        <button
                          onClick={() => handlePickTheme(t)}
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

                          {isPack && t.packSummary && (
                            <p
                              className="mt-2 line-clamp-2 text-[11px] leading-snug"
                              style={{ color: t.textSecondary }}
                            >
                              {t.packSummary}
                            </p>
                          )}
                        </button>

                        <div className="relative z-10 mt-2.5 flex items-center justify-between">
                          <span className="text-[11px]" style={{ color: t.textSecondary }}>
                            {selected
                              ? isPack
                                ? 'Complete Pack · Active'
                                : 'Active'
                              : isPack
                              ? 'Complete Pack'
                              : t.isGlass
                              ? 'Liquid Glass'
                              : t.isDark
                              ? 'Dark'
                              : 'Light'}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => setPreviewThemeId(t.id)}
                              aria-label={`Preview ${t.name}`}
                              title="Load in live preview"
                              className="flex h-7 w-7 items-center justify-center rounded-lg opacity-80 hover:opacity-100"
                            >
                              <Eye
                                className="h-3.5 w-3.5"
                                style={{
                                  color: previewing ? t.primary : t.textSecondary,
                                }}
                              />
                            </button>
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
                      </motion.div>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {!isSupporter && (
          <div
            className="flex items-center justify-between gap-3 border-t px-5 py-3"
            style={{ borderColor: rgba(theme.border, 0.16) }}
          >
            <p className="text-xs" style={{ color: accentSafe }}>
              Unlock 14 VIP Luxury, Retro Terminal &amp; Cosmic themes in the Supporter Vault.
            </p>
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={onOpenSupporterVault}
              className="shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-bold"
              style={{ backgroundColor: theme.primary, color: onPrimary }}
            >
              Open Vault
            </motion.button>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
};
