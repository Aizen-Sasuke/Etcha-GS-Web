import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Award,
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
  TrendingUp,
  X,
} from 'lucide-react';
import {
  AnimationRefreshRate,
  CellShape,
  CheckmarkStyle,
  FontKey,
  FrequencyType,
  GlassRenderMode,
  ThemeDefinition,
  TrackerType,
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

interface SampleHabit {
  id: string;
  icon: string;
  title: string;
  baseStreak: number;
  defaultCounts: number[];
}

const SAMPLE_HABITS: SampleHabit[] = [
  {
    id: 'walk',
    icon: '🌱',
    title: 'Morning Walk',
    baseStreak: 12,
    defaultCounts: [1, 1, 0, 1, 1, 1, 0],
  },
  {
    id: 'read',
    icon: '📚',
    title: 'Read 20 Pages',
    baseStreak: 7,
    defaultCounts: [1, 0, 1, 1, 1, 0, 1],
  },
  {
    id: 'water',
    icon: '💧',
    title: 'Hydrate 2L',
    baseStreak: 19,
    defaultCounts: [1, 1, 1, 1, 0, 1, 0],
  },
];

const PREVIEW_DAYS = [
  { label: 'Mon', dayNum: 12, dateString: '2026-06-12' },
  { label: 'Tue', dayNum: 13, dateString: '2026-06-13' },
  { label: 'Wed', dayNum: 14, dateString: '2026-06-14' },
  { label: 'Thu', dayNum: 15, dateString: '2026-06-15' },
  { label: 'Fri', dayNum: 16, dateString: '2026-06-16' },
  { label: 'Sat', dayNum: 17, dateString: '2026-06-17' },
  { label: 'Sun', dayNum: 18, dateString: '2026-06-18' },
];

const MONTHLY_DATA = {
  year: [
    { label: 'J', val: 48 },
    { label: 'F', val: 64 },
    { label: 'M', val: 58 },
    { label: 'A', val: 82 },
    { label: 'M', val: 74 },
    { label: 'J', val: 94 },
  ],
  all: [
    { label: 'J', val: 72 },
    { label: 'F', val: 79 },
    { label: 'M', val: 68 },
    { label: 'A', val: 91 },
    { label: 'M', val: 86 },
    { label: 'J', val: 96 },
  ],
};

const DOW_DATA = {
  year: [
    { label: 'M', val: 88 },
    { label: 'T', val: 76 },
    { label: 'W', val: 82 },
    { label: 'T', val: 70 },
    { label: 'F', val: 92 },
    { label: 'S', val: 64 },
    { label: 'S', val: 78 },
  ],
  all: [
    { label: 'M', val: 92 },
    { label: 'T', val: 84 },
    { label: 'W', val: 88 },
    { label: 'T', val: 78 },
    { label: 'F', val: 95 },
    { label: 'S', val: 74 },
    { label: 'S', val: 82 },
  ],
};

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
  const [selectedHabitId, setSelectedHabitId] = useState<string>('walk');
  const [habitCountsMap, setHabitCountsMap] = useState<Record<string, number[]>>(() =>
    Object.fromEntries(SAMPLE_HABITS.map((h) => [h.id, [...h.defaultCounts]]))
  );
  const [rangeMode, setRangeMode] = useState<'year' | 'all'>('year');
  const [sampleEmoji, setSampleEmoji] = useState('🌱');
  const [sampleTitle, setSampleTitle] = useState('Morning Walk');
  const [sampleType, setSampleType] = useState<TrackerType>('good');
  const [sampleFreq, setSampleFreq] = useState<FrequencyType>('daily');

  const activeHabit = useMemo(
    () => SAMPLE_HABITS.find((h) => h.id === selectedHabitId) ?? SAMPLE_HABITS[0],
    [selectedHabitId]
  );
  const counts = habitCountsMap[activeHabit.id] ?? activeHabit.defaultCounts;
  const packAsset = AIZEN_PACK_ASSETS[theme.id];

  const completedInWeek = useMemo(() => counts.filter((c) => c > 0).length, [counts]);
  const streakCount = activeHabit.baseStreak + completedInWeek;
  const strengthPct = Math.min(99, 56 + completedInWeek * 6);

  const routineCompleted = useMemo(
    () =>
      SAMPLE_HABITS.filter((h) => (habitCountsMap[h.id]?.[6] ?? 0) > 0).length,
    [habitCountsMap]
  );

  const toggleDay = (idx: number) => {
    setHabitCountsMap((prev) => ({
      ...prev,
      [activeHabit.id]: (prev[activeHabit.id] ?? activeHabit.defaultCounts).map(
        (v, i) => (i === idx ? (v > 0 ? 0 : 1) : v)
      ),
    }));
  };

  return (
    <div className="relative flex min-h-[430px] flex-col justify-between overflow-hidden p-3.5 sm:p-4">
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
          aria-label="Preview scene"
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
      <div className="relative z-10 my-2.5 flex-1">
        <AnimatePresence mode="wait">
          {sceneTab === 'overview' ? (
            <motion.div
              key="scene_overview"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="space-y-2.5"
            >
              {/* Real Habit Switcher Chips */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {SAMPLE_HABITS.map((h) => {
                  const selected = h.id === activeHabit.id;
                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => setSelectedHabitId(h.id)}
                      className="theme-chip flex min-h-[28px] shrink-0 items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap"
                      style={{
                        backgroundColor: selected
                          ? theme.primary
                          : rgba(theme.border, theme.isDark ? 0.16 : 0.08),
                        color: selected ? onPrimary : theme.textPrimary,
                        border: `1px solid ${
                          selected ? theme.primary : rgba(theme.border, 0.2)
                        }`,
                      }}
                    >
                      <span>{h.icon}</span>
                      <span>{h.title}</span>
                    </button>
                  );
                })}
              </div>

              {/* Representative HomeView Status Card */}
              <div className="rounded-2xl p-3 glass-elevated space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base glass-subtle">
                      {activeHabit.icon}
                    </span>
                    <div>
                      <h3
                        className="text-xs font-bold leading-tight"
                        style={{ color: theme.textPrimary }}
                      >
                        {activeHabit.title}
                      </h3>
                      <div className="mt-0.5 flex items-baseline gap-1">
                        <span
                          className="text-xl font-bold tracking-tight tabular-nums"
                          style={{ color: theme.textPrimary }}
                        >
                          {streakCount}
                        </span>
                        <span
                          className="text-[11px] font-medium"
                          style={{ color: theme.textSecondary }}
                        >
                          day streak
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <p
                      className="text-[10px] font-medium"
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
                    <span>
                      {counts[6] > 0 ? 'Checked In Today' : '+1 Check-In Today'}
                    </span>
                  </button>
                  <span
                    className="flex min-h-[34px] items-center rounded-xl px-2.5 text-[11px] font-semibold tabular-nums glass-subtle"
                    style={{ color: theme.textPrimary }}
                  >
                    {routineCompleted}/{SAMPLE_HABITS.length} done
                  </span>
                </div>
              </div>

              {/* Real <CalendarCell> Strip */}
              <div className="rounded-2xl p-3 glass-card space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold" style={{ color: theme.textPrimary }}>
                    Weekly Grid · Real Cells
                  </span>
                  <span style={{ color: theme.textSecondary }}>Tap to log</span>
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
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="grid flex-1 grid-cols-4 items-center rounded-2xl px-2 py-1 glass-dock">
                  {[
                    { icon: Home, label: 'Home', active: true },
                    { icon: BarChart3, label: 'Analytics', active: false },
                    { icon: Clock, label: 'History', active: false },
                    { icon: Settings, label: 'Settings', active: false },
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
                <div
                  className="theme-cta flex h-9 w-9 shrink-0 items-center justify-center rounded-full shadow"
                  aria-hidden="true"
                >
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
              {/* Summary Stat Tiles (mirrors AnalyticsView 4-card header) */}
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-2xl p-2.5 glass-card">
                  <p className="text-[10px]" style={{ color: theme.textSecondary }}>
                    Logged Days
                  </p>
                  <p
                    className="mt-0.5 text-base font-bold tabular-nums"
                    style={{ color: theme.textPrimary }}
                  >
                    {rangeMode === 'year' ? 142 : 318}
                  </p>
                </div>
                <div className="rounded-2xl p-2.5 glass-card">
                  <p className="text-[10px]" style={{ color: theme.textSecondary }}>
                    Strength
                  </p>
                  <p
                    className="mt-0.5 text-base font-bold tabular-nums"
                    style={{ color: accentSafe }}
                  >
                    {strengthPct}%
                  </p>
                </div>
                <div className="rounded-2xl p-2.5 glass-card">
                  <p className="text-[10px]" style={{ color: theme.textSecondary }}>
                    Best Streak
                  </p>
                  <p
                    className="mt-0.5 text-base font-bold tabular-nums"
                    style={{ color: theme.textPrimary }}
                  >
                    42d
                  </p>
                </div>
              </div>

              {/* Monthly Consistency + Range Switch */}
              <div className="flex items-center justify-between gap-2.5 rounded-2xl p-2.5 glass-card">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-semibold">
                    <span style={{ color: theme.textPrimary }}>Month Consistency</span>
                    <span className="tabular-nums" style={{ color: accentSafe }}>
                      {rangeMode === 'year' ? '88%' : '91%'}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full glass-subtle">
                    <div
                      className="theme-progress-fill h-full rounded-full transition-all duration-300"
                      style={{ width: rangeMode === 'year' ? '88%' : '91%' }}
                    />
                  </div>
                </div>
                <div className="flex items-center gap-0.5 rounded-lg p-0.5 glass-subtle">
                  {(['year', 'all'] as const).map((r) => {
                    const active = rangeMode === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRangeMode(r)}
                        className="rounded-md px-2 py-1 text-[10px] font-semibold"
                        style={{
                          backgroundColor: active ? theme.primary : 'transparent',
                          color: active ? onPrimary : theme.textSecondary,
                        }}
                      >
                        {r === 'year' ? 'Year' : 'All'}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Monthly Trend + Day-of-Week Side by Side */}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-2xl p-3 glass-card space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold" style={{ color: theme.textPrimary }}>
                      Monthly
                    </span>
                    <TrendingUp className="h-3.5 w-3.5" style={{ color: accentSafe }} />
                  </div>
                  <div className="flex h-20 items-end gap-1.5 pt-1">
                    {MONTHLY_DATA[rangeMode].map((bar) => (
                      <div
                        key={bar.label}
                        className="flex h-full flex-1 flex-col items-center gap-1"
                      >
                        <div className="flex w-full flex-1 items-end">
                          <div
                            className="theme-chart-bar w-full rounded-t-md transition-all duration-300"
                            style={{ height: `${bar.val}%` }}
                          />
                        </div>
                        <span
                          className="text-[9px] font-medium"
                          style={{ color: theme.textSecondary }}
                        >
                          {bar.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl p-3 glass-card space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold" style={{ color: theme.textPrimary }}>
                      Rhythm
                    </span>
                    <Flame className="h-3.5 w-3.5" style={{ color: accentSafe }} />
                  </div>
                  <div className="flex h-20 items-end gap-1 pt-1">
                    {DOW_DATA[rangeMode].map((bar, idx) => (
                      <div
                        key={`${bar.label}_${idx}`}
                        className="flex h-full flex-1 flex-col items-center gap-1"
                      >
                        <div className="flex w-full flex-1 items-end">
                          <div
                            className="theme-chart-bar w-full rounded-t-md transition-all duration-300"
                            style={{ height: `${bar.val}%` }}
                          />
                        </div>
                        <span
                          className="text-[9px] font-medium"
                          style={{ color: theme.textSecondary }}
                        >
                          {bar.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Milestones Strip */}
              <div className="rounded-2xl p-2.5 glass-elevated">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-bold" style={{ color: theme.textPrimary }}>
                    Streak Milestones
                  </span>
                  <Award className="h-3.5 w-3.5" style={{ color: accentSafe }} />
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { label: '7d', unlocked: true },
                    { label: '14d', unlocked: true },
                    { label: '30d', unlocked: true },
                    { label: '100d', unlocked: false },
                  ].map((ms) => (
                    <div
                      key={ms.label}
                      className="flex items-center justify-center gap-1 rounded-xl py-1.5 text-[10px] font-bold tabular-nums"
                      style={{
                        backgroundColor: ms.unlocked
                          ? rgba(theme.primary, 0.18)
                          : rgba(theme.border, 0.08),
                        border: `1px solid ${
                          ms.unlocked ? theme.primary : rgba(theme.border, 0.16)
                        }`,
                        color: theme.textPrimary,
                        opacity: ms.unlocked ? 1 : 0.6,
                      }}
                    >
                      <span>{ms.unlocked ? '🏆' : '🔒'}</span>
                      <span>{ms.label}</span>
                    </div>
                  ))}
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
              {/* Faithful HabitEditorModal Replica inside .glass-modal */}
              <div className="overflow-hidden rounded-2xl glass-modal">
                <div
                  className="flex items-center justify-between border-b px-3.5 py-2.5"
                  style={{ borderColor: rgba(theme.border, 0.16) }}
                >
                  <h3 className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                    Habit Settings
                  </h3>
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-lg glass-subtle"
                    style={{ color: theme.textPrimary }}
                    aria-hidden="true"
                  >
                    <X className="h-3.5 w-3.5" />
                  </span>
                </div>

                <div className="space-y-3 p-3.5">
                  <div className="space-y-1">
                    <label
                      className="block text-[10px] font-semibold"
                      style={{ color: theme.textSecondary }}
                    >
                      Habit Name &amp; Emoji
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={sampleEmoji}
                        onChange={(e) => setSampleEmoji(e.target.value)}
                        maxLength={4}
                        aria-label="Preview habit emoji"
                        className="theme-input h-9 w-11 rounded-xl text-center text-sm"
                        style={{ color: theme.textPrimary }}
                      />
                      <input
                        type="text"
                        value={sampleTitle}
                        onChange={(e) => setSampleTitle(e.target.value)}
                        aria-label="Preview habit title input"
                        className="theme-input h-9 flex-1 rounded-xl px-3 text-xs font-semibold"
                        style={{ color: theme.textPrimary }}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span
                      className="block text-[10px] font-semibold"
                      style={{ color: theme.textSecondary }}
                    >
                      Habit Type
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'good', label: 'Build Good' },
                          { id: 'misc', label: 'Misc' },
                          { id: 'bad', label: 'Quit' },
                        ] as { id: TrackerType; label: string }[]
                      ).map((opt) => {
                        const active = sampleType === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setSampleType(opt.id)}
                            className="theme-chip min-h-[30px] rounded-xl text-[11px] font-semibold"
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
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span
                      className="block text-[10px] font-semibold"
                      style={{ color: theme.textSecondary }}
                    >
                      Schedule Frequency
                    </span>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        [
                          { id: 'daily', label: 'Daily' },
                          { id: 'weekdays', label: 'Weekdays' },
                          { id: 'custom_days', label: 'Custom' },
                          { id: 'weekly_quota', label: 'Weekly' },
                        ] as { id: FrequencyType; label: string }[]
                      ).map((f) => {
                        const active = sampleFreq === f.id;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setSampleFreq(f.id)}
                            className="theme-chip min-h-[28px] rounded-xl px-1 text-[10px] font-semibold"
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
                            {f.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div
                    className="flex items-center justify-end gap-2 border-t pt-2.5"
                    style={{ borderColor: rgba(theme.border, 0.14) }}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectSceneTab('overview')}
                      className="flex min-h-[32px] items-center rounded-xl px-3 text-xs font-semibold glass-subtle"
                      style={{ color: theme.textSecondary }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={onApply}
                      className="theme-cta flex min-h-[32px] items-center rounded-xl px-3.5 text-xs font-bold"
                    >
                      Save Habit
                    </button>
                  </div>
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
