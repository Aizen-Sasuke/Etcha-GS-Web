import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Archive,
  Bell,
  BookOpen,
  Clock,
  Cloud,
  Crown,
  Database,
  Download,
  Lock,
  Palette,
  Plane,
  RotateCcw,
  Sparkles,
  Trash2,
  Type,
  Waves,
} from 'lucide-react';
import {
  AnimationRefreshRate,
  CellShape,
  CheckmarkStyle,
  GlassRenderMode,
  PreferencesMap,
  SyncStatusSnapshot,
} from '../types/etcha';
import { useTheme } from '../theme/ThemeProvider';
import { rgba } from '../theme/contrast';
import {
  BUILT_IN_THEMES,
  CELL_SHAPE_OPTIONS,
  CHECKMARK_STYLE_OPTIONS,
  FONT_DEFINITIONS,
} from '../theme/themes';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  getNotificationPermissionStatus,
  NotificationPermissionState,
} from '../utils/celebrations';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { getMotionTimings } from '../utils/motion';

interface SettingsViewProps {
  prefs: PreferencesMap;
  archivedCount: number;
  hasDemoHabit: boolean;
  syncStatus?: SyncStatusSnapshot;
  onUpdatePref: <K extends keyof PreferencesMap>(
    key: K,
    value: PreferencesMap[K]
  ) => void;
  onOpenThemeStudio: () => void;
  onOpenTypographyStudio: () => void;
  onOpenVacationModal: () => void;
  onOpenArchivedModal: () => void;
  onOpenBackupModal: () => void;
  onOpenSyncModal: () => void;
  onOpenSupporterModal: () => void;
  onOpenOnboarding: () => void;
  onReloadDemo: () => void;
  onClearDemo: () => void;
  onRequestNotificationPermission: () => Promise<NotificationPermissionState>;
}

export const SettingsView: React.FC<SettingsViewProps> = React.memo(({
  prefs,
  archivedCount,
  hasDemoHabit,
  syncStatus,
  onUpdatePref,
  onOpenThemeStudio,
  onOpenTypographyStudio,
  onOpenVacationModal,
  onOpenArchivedModal,
  onOpenBackupModal,
  onOpenSyncModal,
  onOpenSupporterModal,
  onOpenOnboarding,
  onReloadDemo,
  onClearDemo,
  onRequestNotificationPermission,
}) => {
  const { theme, accentSafe, onPrimary, isLockedPack, refreshRate } = useTheme();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const currentFont =
    FONT_DEFINITIONS.find((f) => f.id === prefs.selected_font)?.name ??
    'Space Grotesk';
  const ambientOn = prefs.ambient_motion_enabled === 'true';
  const celebrationsOn = prefs.celebrations_enabled !== 'false';
  const [notifPermission, setNotifPermission] = useState<NotificationPermissionState>(() =>
    getNotificationPermissionStatus()
  );
  const [reminderNotice, setReminderNotice] = useState<string | null>(null);
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);
  const [showIOSInstallTip, setShowIOSInstallTip] = useState(false);
  const remindersPrefOn = prefs.reminders_enabled === 'true';
  const remindersActive = remindersPrefOn && notifPermission === 'granted';
  const rolloverHour = prefs.day_rollover_hour || '0';
  const isSupporter = prefs.is_supporter === 'true';

  useEffect(() => {
    const refreshPermission = () => {
      setNotifPermission(getNotificationPermissionStatus());
    };
    window.addEventListener('focus', refreshPermission);
    document.addEventListener('visibilitychange', refreshPermission);
    return () => {
      window.removeEventListener('focus', refreshPermission);
      document.removeEventListener('visibilitychange', refreshPermission);
    };
  }, []);

  const prefersReduced = usePrefersReducedMotion();
  const timings = getMotionTimings(refreshRate, prefersReduced);

  const TogglePill: React.FC<{
    checked: boolean;
    onChange: (next: boolean) => void;
    label: string;
  }> = ({ checked, onChange, label }) => (
    <motion.button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      whileTap={prefersReduced ? undefined : { scale: 0.94 }}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors"
      style={{
        backgroundColor: checked ? theme.primary : rgba(theme.border, 0.22),
      }}
    >
      <motion.span
        initial={false}
        animate={{ x: checked ? 20 : 0 }}
        transition={timings.microSpring}
        className="h-5 w-5 rounded-full bg-white shadow"
      />
    </motion.button>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight" style={{ color: theme.textPrimary }}>
          Settings & Preferences
        </h1>
        <p className="text-xs" style={{ color: theme.textSecondary }}>
          Customize Liquid Glass aesthetics, schedule behavior, and local backups
        </p>
      </div>

      {/* Supporter Vault Hero */}
      <button
        onClick={onOpenSupporterModal}
        className="flex w-full items-center justify-between gap-4 rounded-3xl p-5 text-left transition-transform active:scale-[0.99] glass-elevated"
      >
        <div className="flex items-center gap-3.5">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-xl"
            style={{ backgroundColor: theme.primary, color: onPrimary }}
          >
            <Crown className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-base font-bold" style={{ color: theme.textPrimary }}>
              {isSupporter ? 'Supporter Vault Active' : 'Supporter & Streak Freeze Vault'}
            </h2>
            <p className="text-xs" style={{ color: theme.textSecondary }}>
              {isSupporter
                ? `VIP themes unlocked · ${prefs.supporter_vault_freezes || 0} Streak Freezes in vault`
                : 'Unlock VIP Luxury & Retro themes, Supporter Emblem, and Streak Freezes'}
            </p>
          </div>
        </div>
        <span
          className="shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold"
          style={{ backgroundColor: rgba(theme.primary, 0.14), color: accentSafe }}
        >
          Open Vault
        </span>
      </button>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
      {/* Group 1: Appearance */}
      <section className="min-w-0 rounded-3xl p-5 glass-card space-y-4">
        <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
          Appearance
        </h2>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            onClick={onOpenThemeStudio}
            className="flex min-h-[60px] items-center justify-between gap-3 rounded-2xl p-3.5 text-left glass-subtle"
          >
            <div className="flex items-center gap-3">
              <Palette className="h-5 w-5" style={{ color: accentSafe }} />
              <div>
                <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                  Theme Studio
                </p>
                <p className="text-xs" style={{ color: theme.textSecondary }}>
                  {theme.name} ({BUILT_IN_THEMES.length} built-in + custom)
                </p>
              </div>
            </div>
            <span
              className="h-6 w-6 rounded-full border"
              style={{
                backgroundColor: theme.primary,
                borderColor: theme.border,
              }}
            />
          </button>

          <button
            onClick={onOpenTypographyStudio}
            disabled={isLockedPack}
            className={`flex min-h-[60px] items-center justify-between gap-3 rounded-2xl p-3.5 text-left glass-subtle ${
              isLockedPack ? 'cursor-not-allowed opacity-60' : ''
            }`}
          >
            <div className="flex items-center gap-3">
              <Type className="h-5 w-5" style={{ color: accentSafe }} />
              <div>
                <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                  Typography Studio
                </p>
                <p className="text-xs" style={{ color: theme.textSecondary }}>
                  {isLockedPack ? `Locked by ${theme.name} pack` : currentFont}
                </p>
              </div>
            </div>
            {isLockedPack ? (
              <Lock className="h-4 w-4 shrink-0" style={{ color: theme.textSecondary }} />
            ) : (
              <span className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                Aa
              </span>
            )}
          </button>
        </div>

        {isLockedPack && (
          <div
            className="flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 glass-subtle"
          >
            <div className="flex items-center gap-2.5">
              <Lock className="h-4 w-4 shrink-0" style={{ color: accentSafe }} />
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                <span className="font-semibold" style={{ color: theme.textPrimary }}>
                  Complete Theme Pack:
                </span>{' '}
                {theme.packSummary || 'Exclusive box shapes, calendar tiles, and font are curated as a locked set.'}
              </p>
            </div>
          </div>
        )}

        {/* Calendar Cell Shape */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold" style={{ color: theme.textSecondary }}>
              Calendar Cell Shape
            </p>
            {isLockedPack && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium" style={{ color: accentSafe }}>
                <Lock className="h-3 w-3" />
                Pack locked
              </span>
            )}
          </div>
          <div
            role="group"
            aria-label="Calendar Cell Shape"
            className={`flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar ${
              isLockedPack ? 'pointer-events-none opacity-50' : ''
            }`}
          >
            {CELL_SHAPE_OPTIONS.map((opt) => {
              const active = prefs.calendar_cell_shape === opt.id;
              return (
                <button
                  key={opt.id}
                  aria-pressed={active}
                  disabled={isLockedPack}
                  onClick={() =>
                    onUpdatePref('calendar_cell_shape', opt.id as CellShape)
                  }
                  className="theme-chip min-h-[38px] shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap"
                  style={{
                    backgroundColor: active ? theme.primary : rgba(theme.border, 0.08),
                    color: active ? onPrimary : theme.textPrimary,
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Checkmark Style */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold" style={{ color: theme.textSecondary }}>
              Checkmark Style
            </p>
            {isLockedPack && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium" style={{ color: accentSafe }}>
                <Lock className="h-3 w-3" />
                Pack locked
              </span>
            )}
          </div>
          <div
            role="group"
            aria-label="Checkmark Style"
            className={`flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar ${
              isLockedPack ? 'pointer-events-none opacity-50' : ''
            }`}
          >
            {CHECKMARK_STYLE_OPTIONS.map((opt) => {
              const active = prefs.checkmark_style === opt.id;
              return (
                <button
                  key={opt.id}
                  aria-pressed={active}
                  disabled={isLockedPack}
                  onClick={() =>
                    onUpdatePref('checkmark_style', opt.id as CheckmarkStyle)
                  }
                  className="theme-chip min-h-[38px] shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap"
                  style={{
                    backgroundColor: active ? theme.primary : rgba(theme.border, 0.08),
                    color: active ? onPrimary : theme.textPrimary,
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Glass Surface Engine */}
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-medium" style={{ color: theme.textPrimary }}>
                Glass Surface Engine
              </p>
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                Actual Glass uses zero-blur bevel refraction; Auto uses Actual Glass on Aizen&apos;s touch
              </p>
            </div>
            <div
              className="flex items-center gap-1 rounded-xl p-1 glass-subtle"
              role="group"
              aria-label="Glass Surface Engine"
            >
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
                    aria-pressed={active}
                    onClick={() => onUpdatePref('glass_render_mode', opt.id)}
                    className="relative min-h-[34px] shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors"
                    style={{
                      color: active ? onPrimary : theme.textSecondary,
                    }}
                  >
                    {active && (
                      <motion.span
                        layoutId="settings_glass_pill"
                        className="absolute inset-0 rounded-lg"
                        style={{ backgroundColor: theme.primary }}
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Animation Refresh Rate (60Hz / 100Hz / 120Hz) */}
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-medium" style={{ color: theme.textPrimary }}>
                Motion Frame Rate
              </p>
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                Tunes canvas shaders and spring physics cadence across all views
              </p>
            </div>
            <div
              className="flex items-center gap-1 rounded-xl p-1 glass-subtle"
              role="group"
              aria-label="Motion Frame Rate"
            >
              {(['60', '100', '120'] as AnimationRefreshRate[]).map((hz) => {
                const active = refreshRate === hz;
                return (
                  <button
                    key={hz}
                    aria-pressed={active}
                    onClick={() => onUpdatePref('animation_refresh_rate', hz)}
                    className="relative min-h-[34px] shrink-0 rounded-lg px-3 py-1 text-xs font-bold tabular-nums whitespace-nowrap transition-colors"
                    style={{
                      color: active ? onPrimary : theme.textSecondary,
                    }}
                  >
                    {active && (
                      <motion.span
                        layoutId="settings_hz_pill"
                        className="absolute inset-0 rounded-lg"
                        style={{ backgroundColor: theme.primary }}
                      />
                    )}
                    <span className="relative z-10">{hz}Hz</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Toggles */}
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Waves className="h-4 w-4" style={{ color: accentSafe }} />
              <div>
                <p className="text-sm font-medium" style={{ color: theme.textPrimary }}>
                  Ambient Motion
                </p>
                <p className="text-xs" style={{ color: theme.textSecondary }}>
                  Gentle animated mesh drift & elemental shaders
                </p>
              </div>
            </div>
            <TogglePill
              checked={ambientOn}
              onChange={(v) =>
                onUpdatePref('ambient_motion_enabled', v ? 'true' : 'false')
              }
              label="Ambient Motion"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Sparkles className="h-4 w-4" style={{ color: accentSafe }} />
              <div>
                <p className="text-sm font-medium" style={{ color: theme.textPrimary }}>
                  Celebration Effects
                </p>
                <p className="text-xs" style={{ color: theme.textSecondary }}>
                  Confetti burst when checking in on a habit
                </p>
              </div>
            </div>
            <TogglePill
              checked={celebrationsOn}
              onChange={(v) =>
                onUpdatePref('celebrations_enabled', v ? 'true' : 'false')
              }
              label="Celebration Effects"
            />
          </div>
        </div>
      </section>

      <div className="min-w-0 space-y-5">
      {/* Group 2: Schedule & Behavior */}
      <section className="rounded-3xl p-5 glass-card space-y-4">
        <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
          Schedule & Behavior
        </h2>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Clock className="h-4 w-4" style={{ color: accentSafe }} />
            <div>
              <p className="text-sm font-medium" style={{ color: theme.textPrimary }}>
                Day Rollover Hour
              </p>
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                Late-night check-ins before this hour count toward yesterday
              </p>
            </div>
          </div>
          <select
            value={rolloverHour}
            onChange={(e) => onUpdatePref('day_rollover_hour', e.target.value)}
            aria-label="Day Rollover Hour"
            className="theme-input min-h-[38px] rounded-xl px-3 text-xs font-semibold"
            style={{ color: theme.textPrimary }}
          >
            <option value="0">12:00 AM (Midnight)</option>
            <option value="1">1:00 AM</option>
            <option value="2">2:00 AM</option>
            <option value="3">3:00 AM</option>
            <option value="4">4:00 AM</option>
          </select>
        </div>

        <button
          onClick={onOpenVacationModal}
          className="flex w-full min-h-[54px] items-center justify-between gap-3 rounded-2xl p-3.5 text-left glass-subtle"
        >
          <div className="flex items-center gap-3">
            <Plane className="h-4 w-4" style={{ color: accentSafe }} />
            <div>
              <p className="text-sm font-medium" style={{ color: theme.textPrimary }}>
                Vacation Mode
              </p>
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                {prefs.vacation_enabled === 'true'
                  ? `Active: ${prefs.vacation_start_date} → ${prefs.vacation_end_date}`
                  : 'Protect all streaks while traveling or resting'}
              </p>
            </div>
          </div>
          <span
            className="text-xs font-semibold"
            style={{ color: accentSafe }}
          >
            Configure
          </span>
        </button>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Bell className="h-4 w-4" style={{ color: accentSafe }} />
              <div>
                <p className="text-sm font-medium" style={{ color: theme.textPrimary }}>
                  Daily Habit Reminders
                </p>
                <p className="text-xs" style={{ color: theme.textSecondary }}>
                  {notifPermission === 'unsupported'
                    ? 'Browser notifications are not supported here'
                    : notifPermission === 'denied'
                    ? 'Notifications blocked in browser settings'
                    : remindersPrefOn && notifPermission === 'default'
                    ? 'Permission required to deliver notifications'
                    : remindersActive
                    ? `Active browser notification at ${prefs.reminder_time || '21:00'}`
                    : `Browser notification at ${prefs.reminder_time || '21:00'}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <input
                type="time"
                value={prefs.reminder_time || '21:00'}
                onChange={(e) => onUpdatePref('reminder_time', e.target.value)}
                aria-label="Global reminder time"
                className="theme-input min-h-[36px] rounded-xl px-2.5 text-xs font-semibold"
                style={{ color: theme.textPrimary }}
              />
              <TogglePill
                checked={remindersActive}
                onChange={async (v) => {
                  setReminderNotice(null);
                  if (!v) {
                    onUpdatePref('reminders_enabled', 'false');
                    return;
                  }
                  const status = await onRequestNotificationPermission();
                  setNotifPermission(status);
                  if (status === 'granted') {
                    onUpdatePref('reminders_enabled', 'true');
                  } else {
                    onUpdatePref('reminders_enabled', 'false');
                    setReminderNotice(
                      status === 'unsupported'
                        ? 'Browser notifications are unavailable in this browser or context.'
                        : status === 'denied'
                        ? 'Notifications are blocked. Allow notifications for Etcha in browser site settings to turn reminders on.'
                        : 'Notification permission was not granted, so reminders remain off.'
                    );
                  }
                }}
                label="Daily Habit Reminders"
              />
            </div>
          </div>
          {reminderNotice && (
            <p
              role="status"
              className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-medium text-amber-700 dark:text-amber-400"
            >
              {reminderNotice}
            </p>
          )}
        </div>
      </section>

      {/* Group 3: Habits & Data */}
      <section className="rounded-3xl p-5 glass-card space-y-3">
        <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
          Habits & Data
        </h2>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            onClick={onOpenSyncModal}
            className="sm:col-span-2 flex min-h-[58px] items-center justify-between gap-3 rounded-2xl p-3.5 text-left glass-elevated"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Cloud className="h-5 w-5 shrink-0" style={{ color: accentSafe }} />
              <div className="min-w-0">
                <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                  Cross-Device Sync (Cloud, Drive &amp; QR)
                </p>
                <p className="truncate text-xs" style={{ color: theme.textSecondary }}>
                  {!syncStatus || syncStatus.state === 'signed_out'
                    ? 'Sign in with Google for live Firestore sync, Drive backups, or QR transfer'
                    : syncStatus.state === 'conflict'
                    ? `${syncStatus.conflictCount} sync conflict(s) need your decision`
                    : syncStatus.state === 'account_mismatch'
                    ? 'Different account detected — confirm switch before syncing'
                    : syncStatus.state === 'error'
                    ? syncStatus.lastError || 'Sync failed — tap to inspect and retry'
                    : syncStatus.state === 'offline_queued'
                    ? `Offline — ${syncStatus.pendingCount} pending change(s) queued`
                    : syncStatus.state === 'syncing'
                    ? 'Syncing with cloud...'
                    : syncStatus.lastSyncedAt
                    ? `Synced as ${syncStatus.email || 'Google account'} · ${new Date(syncStatus.lastSyncedAt).toLocaleTimeString()}`
                    : `Connected as ${syncStatus.email || 'Google account'}`}
                </p>
              </div>
            </div>
            <span
              className="shrink-0 text-xs font-semibold"
              style={{
                color:
                  syncStatus?.state === 'error' ||
                  syncStatus?.state === 'conflict' ||
                  syncStatus?.state === 'account_mismatch'
                    ? theme.isDark
                      ? '#F87171'
                      : '#B91C1C'
                    : accentSafe,
              }}
            >
              {syncStatus?.state === 'conflict'
                ? 'Resolve'
                : syncStatus?.state === 'error'
                ? 'Retry'
                : 'Manage'}
            </span>
          </button>

          <button
            onClick={onOpenBackupModal}
            className="flex min-h-[56px] items-center gap-3 rounded-2xl p-3.5 text-left glass-subtle"
          >
            <Database className="h-5 w-5 shrink-0" style={{ color: accentSafe }} />
            <div>
              <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                Snapshots &amp; Backup
              </p>
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                Etcha JSON v3, CSV export, browser restore points
              </p>
            </div>
          </button>

          <button
            onClick={onOpenArchivedModal}
            className="flex min-h-[56px] items-center justify-between gap-3 rounded-2xl p-3.5 text-left glass-subtle"
          >
            <div className="flex items-center gap-3">
              <Archive className="h-5 w-5 shrink-0" style={{ color: accentSafe }} />
              <div>
                <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                  Archived Habits
                </p>
                <p className="text-xs" style={{ color: theme.textSecondary }}>
                  Restore or delete archived trackers
                </p>
              </div>
            </div>
            <span className="text-xs font-bold tabular-nums" style={{ color: theme.textPrimary }}>
              {archivedCount}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            onClick={onOpenOnboarding}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold glass-subtle"
            style={{ color: accentSafe }}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Quick Start &amp; Recovery Guide</span>
          </button>

          <button
            onClick={onReloadDemo}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reload Sample Morning Walk</span>
          </button>

          {hasDemoHabit && !confirmClearDemo && (
            <button
              onClick={() => setConfirmClearDemo(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-red-700 dark:text-red-400 glass-subtle"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Demo Habit</span>
            </button>
          )}

          {!isInstalled && (isInstallable || isIOS) && (
            <button
              onClick={() =>
                isInstallable ? void install() : setShowIOSInstallTip((v) => !v)
              }
              className="theme-cta inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isInstallable ? 'Install Etcha PWA' : 'iOS Install Guide'}</span>
            </button>
          )}
        </div>

        {hasDemoHabit && confirmClearDemo && (
          <div className="rounded-2xl border border-red-500/35 bg-red-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs leading-relaxed" style={{ color: theme.textPrimary }}>
              Remove the sample <strong>Morning Walk</strong> habit and its 45 demo logs? Your own habits stay untouched.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearDemo(false)}
                className="min-h-[34px] rounded-xl px-3 text-xs font-semibold glass-subtle"
                style={{ color: theme.textPrimary }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearDemo(false);
                  onClearDemo();
                }}
                className="min-h-[34px] rounded-xl bg-red-600 px-3.5 text-xs font-bold text-white"
              >
                Confirm Clear Demo
              </button>
            </div>
          </div>
        )}

        {showIOSInstallTip && isIOS && !isInstalled && (
          <div className="rounded-2xl p-3.5 text-xs leading-relaxed glass-subtle" style={{ color: theme.textSecondary }}>
            To install Etcha on iPhone or iPad, tap <strong>Share</strong> in Safari and choose{' '}
            <strong>Add to Home Screen</strong>.
          </div>
        )}

        <p className="text-[11px] leading-relaxed pt-1" style={{ color: theme.textSecondary }}>
          Your routines live locally in this browser&apos;s IndexedDB. Export an Etcha JSON backup or connect Cross-Device Sync before clearing browser site data.
        </p>
      </section>
      </div>
      </div>
    </div>
  );
});
