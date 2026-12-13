import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  Check,
  Clock,
  Flame,
  Home,
  LayoutGrid,
  Lock,
  Plus,
  Settings,
  Sliders,
  Sparkles,
} from 'lucide-react';
import {
  AnimationRefreshRate,
  CellShape,
  CheckmarkStyle,
  FontKey,
  GlassRenderMode,
  ThemeDefinition,
} from '../../types/etcha';
import { PreviewThemeProvider, useTheme } from '../../theme/ThemeProvider';
import { AIZEN_PACK_ASSETS } from '../../theme/packAssets';
import { rgba } from '../../theme/contrast';
import { AmbientBackdrop } from '../AmbientBackdrop';
import { CalendarCell } from '../CalendarCell';

interface ScopedThemePreviewProps {
  theme: ThemeDefinition;
  fontKey: FontKey;
  glassRenderMode: GlassRenderMode;
  refreshRate: AnimationRefreshRate;
  cellShape: CellShape;
  checkmarkStyle: CheckmarkStyle;
  isApplied: boolean;
  isLocked: boolean;
  onApply: () => void;
}

type PreviewSceneTab = 'overview' | 'analytics' | 'modal';

const PREVIEW_DAYS = [
  { label: 'Mon', dayNum: 12, dateString: '2026-06-12', defaultCount: 1 },
  { label: 'Tue', dayNum: 13, dateString: '2026-06-13', defaultCount: 1 },
  { label: 'Wed', dayNum: 14, dateString: '2026-06-14', defaultCount: 0 },
  { label: 'Thu', dayNum: 15, dateString: '2026-06-15', defaultCount: 1 },
  { label: 'Fri', dayNum: 16, dateString: '2026-06-16', defaultCount: 1 },
  { label: 'Sat', dayNum: 17, dateString: '2026-06-17', defaultCount: 1 },
  { label: 'Sun', dayNum: 18, dateString: '2026-06-18', defaultCount: 0 },
];

const MONTHLY_SAMPLE = [
  { label: 'J', pct: 48 },
  { label: 'F', pct: 64 },
  { label: 'M', pct: 58 },
  { label: 'A', pct: 82 },
  { label: 'M', pct: 74 },
  { label: 'J', pct: 94 },
];

interface InnerStageProps {
  sceneTab: PreviewSceneTab;
  onSelectSceneTab: (tab: PreviewSceneTab) => void;
  cellShape: CellShape;
  checkmarkStyle: CheckmarkStyle;
  isApplied: boolean;
  isLocked: boolean;
  onApply: () => void;
}

const ScopedPreviewStageContent: React.FC<InnerStageProps> = ({
  sceneTab,
  onSelectSceneTab,
  cellShape,
  checkmarkStyle,
  isApplied,
  isLocked,
  onApply,
}) => {
  const { theme, glassMode, refreshRate, accentSafe, onPrimary } = useTheme();
  const [counts, setCounts] = useState<number[]>(() =>
    PREVIEW_DAYS.map((d) => d.defaultCount)
  );
  const [sampleTitle, setSampleTitle] = useState('Morning Walk');
  const [chipChoice, setChipChoice] = useState<'daily' | 'weekdays'>('daily');

  const packAsset = AIZEN_PACK_ASSETS[theme.id];
  const streakCount = useMemo(
    () => 12 + counts.filter((c) => c > 0).length,
    [counts]
  );
  const strengthPct = useMemo(
    () => Math.min(99, 58 + counts.filter((c) => c > 0).length * 6),
    [counts]
  );

  const toggleDay = (idx: number) => {
    setCounts((prev) => prev.map((v, i) => (i === idx ? (v > 0 ? 0 : 1) : v)));
  };

  return (
    <div className="relative flex min-h-[395px] flex-col justify-between overflow-hidden p-3.5 sm:p-4">
      <AmbientBackdrop ambientMotionEnabled scoped />

      {/* Top Bar: Theme Identity & View Switcher */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {packAsset?.iconSvg ? (
            <img
              src={packAsset.iconSvg}
              alt=""
              className="h-6 w-6 shrink-0 object-contain drop-shadow"
            />
          ) : (
            <span
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
              style={{ backgroundColor: theme.primary, color: onPrimary }}
            >
              E
            </span>
          )}
          <div className="min-w-0">
            <p
              className="truncate text-sm font-bold leading-tight"
              style={{
                color: theme.textPrimary,
                fontFamily: theme.displayFont
                  ? `${theme.displayFont}, inherit`
                  : undefined,
              }}
            >
              {theme.name}
            </p>
            <p
              className="truncate text-[10px] font-medium"
              style={{ color: theme.textSecondary }}
            >
              {theme.category === 'aizens_touch'
                ? theme.badge || "Aizen's touch"
                : theme.isDark
                ? 'Dark'
                : 'Light'}{' '}
              · {glassMode === 'optical' ? 'Actual Glass' : 'CSS Blur'} · {refreshRate}Hz
            </p>
          </div>
        </div>

        <div
          className="flex items-center gap-0.5 rounded-xl p-0.5 glass-subtle"
          role="tablist"
          aria-label="Preview view"
        >
          {(
            [
              { id: 'overview', label: 'Overview', icon: LayoutGrid },
              { id: 'analytics', label: 'Analytics', icon: BarChart3 },
              { id: 'modal', label: 'Modal', icon: Sliders },
            ] as {
              id: PreviewSceneTab;
              label: string;
              icon: React.ComponentType<{ className?: string }>;
            }[]
          ).map((tab) => {
            const Icon = tab.icon;
            const active = sceneTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectSceneTab(tab.id)}
                className="relative flex min-h-[28px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors"
                style={{
                  color: active ? onPrimary : theme.textSecondary,
                }}
              >
                {active && (
                  <motion.span
                    layoutId="preview_scene_tab"
                    className="absolute inset-0 rounded-lg"
                    style={{ backgroundColor: theme.primary }}
                  />
                )}
                <Icon className="relative z-10 h-3 w-3" />
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Live Component Canvas */}
      <div className="relative z-10 my-3 flex-1">
        <AnimatePresence mode="wait">
          {sceneTab === 'overview' ? (
            <motion.div
              key="scene_overview"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="space-y-2.5"
            >
              {/* Representative Dashboard Status Card */}
              <div className="rounded-2xl p-3.5 glass-elevated space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p
                      className="text-[11px] font-medium"
                      style={{ color: theme.textSecondary }}
                    >
                      Active streak
                    </p>
                    <div className="flex items-baseline gap-1.5">
                      <span
                        className="text-2xl font-bold tracking-tight tabular-nums"
                        style={{ color: theme.textPrimary }}
                      >
                        {streakCount}
                      </span>
                      <span
                        className="text-xs font-medium"
                        style={{ color: theme.textSecondary }}
                      >
                        days
                      </span>
                    </div>
                  </div>

                  <div className="text-right">
                    <p
                      className="text-[11px] font-medium"
                      style={{ color: theme.textSecondary }}
                    >
                      Strength
                    </p>
                    <p
                      className="text-xs font-bold tabular-nums"
                      style={{ color: accentSafe }}
                    >
                      {strengthPct}%
                    </p>
                    <div className="mt-1 ml-auto h-1.5 w-20 overflow-hidden rounded-full glass-subtle">
                      <div
                        className="theme-progress-fill h-full rounded-full transition-all duration-300"
                        style={{ width: `${strengthPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleDay(6)}
                    className="theme-cta flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
                  >
                    <Flame className="h-3.5 w-3.5" />
                    <span>{counts[6] > 0 ? 'Checked In Today' : 'Check In Today'}</span>
                  </button>
                  <span
                    className="theme-chip flex min-h-[34px] items-center rounded-xl px-2.5 text-[11px] font-semibold glass-subtle"
                    style={{ color: theme.textPrimary }}
                  >
                    🌱 Walk
                  </span>
                </div>
              </div>

              {/* Real <CalendarCell> Strip */}
              <div className="rounded-2xl p-3 glass-card space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold" style={{ color: theme.textPrimary }}>
                    This Week · Interactive Cells
                  </span>
                  <span style={{ color: theme.textSecondary }}>Tap any day</span>
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {PREVIEW_DAYS.map((day, idx) => (
                    <div key={day.dateString} className="space-y-1 text-center">
                      <span
                        className="block text-[9px] font-semibold"
                        style={{ color: theme.textSecondary }}
                      >
                        {day.label}
                      </span>
                      <CalendarCell
                        dayNum={day.dayNum}
                        dateString={day.dateString}
                        count={counts[idx]}
                        targetCount={1}
                        isToday={idx === 6}
                        isFuture={false}
                        isScheduled
                        isFrozen={idx === 2}
                        isVacation={false}
                        isPaused={false}
                        isBadHabit={false}
                        moodEmoji={idx === 4 ? '✨' : null}
                        hasNotes={idx === 0}
                        habitAccent={theme.primary}
                        cellShape={cellShape}
                        checkmarkStyle={checkmarkStyle}
                        onClick={() => toggleDay(idx)}
                        onQuickToggle={() => toggleDay(idx)}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Real .glass-dock Bottom Navigation Replica */}
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="grid flex-1 grid-cols-4 items-center rounded-2xl px-2 py-1 glass-dock">
                  {[
                    { icon: Home, label: 'Home', active: true },
                    { icon: BarChart3, label: 'Stats', active: false },
                    { icon: Clock, label: 'History', active: false },
                    { icon: Settings, label: 'Prefs', active: false },
                  ].map((nav) => {
                    const NavIcon = nav.icon;
                    return (
                      <div
                        key={nav.label}
                        className="flex flex-col items-center justify-center rounded-xl py-1 text-[9px] font-semibold"
                        style={{
                          color: nav.active ? accentSafe : theme.textSecondary,
                          backgroundColor: nav.active
                            ? rgba(theme.primary, 0.14)
                            : 'transparent',
                        }}
                      >
                        <NavIcon className="h-3.5 w-3.5" />
                        <span>{nav.label}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="theme-cta flex h-9 w-9 shrink-0 items-center justify-center rounded-full shadow">
                  <Plus className="h-4 w-4" />
                </div>
              </div>
            </motion.div>
          ) : sceneTab === 'analytics' ? (
            <motion.div
              key="scene_analytics"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="space-y-2.5"
            >
              {/* Monthly Trend Bars */}
              <div className="rounded-2xl p-3.5 glass-card space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                    Monthly Trend
                  </span>
                  <span
                    className="text-[11px] font-semibold tabular-nums"
                    style={{ color: accentSafe }}
                  >
                    88% consistency
                  </span>
                </div>
                <div className="flex h-24 items-end gap-2 pt-1">
                  {MONTHLY_SAMPLE.map((bar) => (
                    <div
                      key={bar.label}
                      className="flex h-full flex-1 flex-col items-center gap-1"
                    >
                      <div className="flex w-full flex-1 items-end">
                        <div
                          className="theme-chart-bar w-full rounded-t-lg"
                          style={{ height: `${bar.pct}%` }}
                        />
                      </div>
                      <span
                        className="text-[10px] font-medium"
                        style={{ color: theme.textSecondary }}
                      >
                        {bar.label}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full glass-subtle">
                  <div
                    className="theme-progress-fill h-full rounded-full"
                    style={{ width: '88%' }}
                  />
                </div>
              </div>

              {/* Milestone Cards */}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-2xl p-3 glass-elevated">
                  <p className="text-[10px]" style={{ color: theme.textSecondary }}>
                    Best Streak
                  </p>
                  <p
                    className="mt-0.5 text-lg font-bold tabular-nums"
                    style={{ color: theme.textPrimary }}
                  >
                    42 days
                  </p>
                </div>
                <div className="rounded-2xl p-3 glass-elevated">
                  <p className="text-[10px]" style={{ color: theme.textSecondary }}>
                    Total Check-Ins
                  </p>
                  <p
                    className="mt-0.5 text-lg font-bold tabular-nums"
                    style={{ color: accentSafe }}
                  >
                    186
                  </p>
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="scene_modal"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
            >
              {/* Representative .glass-modal Surface */}
              <div className="rounded-2xl p-4 glass-modal space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                    Habit Editor Surface
                  </span>
                  <Sparkles className="h-3.5 w-3.5" style={{ color: accentSafe }} />
                </div>

                <input
                  type="text"
                  value={sampleTitle}
                  onChange={(e) => setSampleTitle(e.target.value)}
                  aria-label="Preview habit title input"
                  className="theme-input min-h-[38px] w-full rounded-xl px-3 text-xs font-semibold"
                  style={{ color: theme.textPrimary }}
                />

                <div className="grid grid-cols-2 gap-2">
                  {(['daily', 'weekdays'] as const).map((opt) => {
                    const active = chipChoice === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setChipChoice(opt)}
                        className="theme-chip min-h-[34px] rounded-xl text-xs font-semibold capitalize"
                        style={{
                          backgroundColor: active
                            ? theme.primary
                            : rgba(theme.border, 0.12),
                          color: active ? onPrimary : theme.textPrimary,
                          border: `1px solid ${
                            active ? theme.primary : rgba(theme.border, 0.2)
                          }`,
                        }}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <span
                    className="flex min-h-[34px] items-center rounded-xl px-3 text-xs font-semibold glass-subtle"
                    style={{ color: theme.textSecondary }}
                  >
                    Cancel
                  </span>
                  <button
                    type="button"
                    onClick={onApply}
                    className="theme-cta flex min-h-[34px] items-center rounded-xl px-3.5 text-xs font-bold"
                  >
                    Save Habit
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Explicit Apply Action Footer (Never auto-applies while browsing) */}
      <div className="relative z-10 flex items-center justify-between gap-2 rounded-2xl px-3 py-2 glass-elevated">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-semibold" style={{ color: theme.textPrimary }}>
            {isApplied
              ? 'Active on live app'
              : isLocked
              ? 'Supporter Vault theme'
              : 'Previewing — not applied yet'}
          </p>
          {theme.packSummary && (
            <p className="truncate text-[10px]" style={{ color: theme.textSecondary }}>
              {theme.packSummary}
            </p>
          )}
        </div>

        <motion.button
          type="button"
          whileHover={!isApplied ? { scale: 1.03 } : undefined}
          whileTap={!isApplied ? { scale: 0.94 } : undefined}
          disabled={isApplied}
          onClick={onApply}
          className="theme-cta inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold whitespace-nowrap disabled:opacity-65"
        >
          {isLocked ? (
            <>
              <Lock className="h-3.5 w-3.5" />
              <span>Unlock Pack</span>
            </>
          ) : isApplied ? (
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
  );
};

export const ScopedThemePreview: React.FC<ScopedThemePreviewProps> = ({
  theme,
  fontKey,
  glassRenderMode,
  refreshRate,
  cellShape,
  checkmarkStyle,
  isApplied,
  isLocked,
  onApply,
}) => {
  const [sceneTab, setSceneTab] = useState<PreviewSceneTab>('overview');

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={theme.id}
        initial={{ opacity: 0.55, scale: 0.985 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0.65, scale: 0.99 }}
        transition={{ duration: 0.2 }}
        className="w-full"
      >
        <PreviewThemeProvider
          theme={theme}
          fontKey={fontKey}
          glassRenderMode={glassRenderMode}
          refreshRate={refreshRate}
          className="relative overflow-hidden rounded-2xl border shadow-lg"
        >
          <ScopedPreviewStageContent
            sceneTab={sceneTab}
            onSelectSceneTab={setSceneTab}
            cellShape={cellShape}
            checkmarkStyle={checkmarkStyle}
            isApplied={isApplied}
            isLocked={isLocked}
            onApply={onApply}
          />
        </PreviewThemeProvider>
      </motion.div>
    </AnimatePresence>
  );
};
