import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  CheckCircle2,
  Clock,
  Cloud,
  Download,
  Home,
  Plus,
  RefreshCw,
  Settings,
  Timer,
  WifiOff,
  X,
} from 'lucide-react';
import { MainTab, SyncStatusSnapshot } from '../types/etcha';
import { useTheme } from '../theme/ThemeProvider';
import { rgba } from '../theme/contrast';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { usePWAUpdate } from '../hooks/usePWAUpdate';
import { useDialogFocus } from '../utils/a11y';
import { MotionBackdrop, MotionDialogPanel } from './MotionPrimitives';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { getMotionTimings } from '../utils/motion';

interface NavShellProps {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  onNewHabit: () => void;
  onOpenFocusTimer: () => void;
  onOpenSync: () => void;
  focusActive: boolean;
  isSupporter: boolean;
  supporterBadgeEnabled: boolean;
  syncStatus?: SyncStatusSnapshot;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: MainTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'history', label: 'History', icon: Clock },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const NavShell: React.FC<NavShellProps> = React.memo(({
  activeTab,
  onSelectTab,
  onNewHabit,
  onOpenFocusTimer,
  onOpenSync,
  focusActive,
  isSupporter,
  supporterBadgeEnabled,
  syncStatus,
  children,
}) => {
  const { theme, onPrimary, accentSafe, refreshRate } = useTheme();
  const prefersReduced = usePrefersReducedMotion();
  const timings = getMotionTimings(refreshRate, prefersReduced);
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const {
    needRefresh,
    offlineReady,
    isUpdating,
    applyUpdate,
    dismissNeedRefresh,
    dismissOfflineReady,
  } = usePWAUpdate();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const iosDialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(iosDialogRef, showIOSGuide);

  const syncLabel = !syncStatus
    ? 'Cloud Sync'
    : syncStatus.state === 'syncing'
    ? 'Syncing...'
    : syncStatus.state === 'conflict'
    ? `Sync (${syncStatus.conflictCount} conflict${syncStatus.conflictCount === 1 ? '' : 's'})`
    : syncStatus.state === 'account_mismatch'
    ? 'Sync Attention'
    : syncStatus.state === 'error'
    ? 'Sync Error'
    : syncStatus.state === 'offline_queued'
    ? `Queued (${syncStatus.pendingCount})`
    : syncStatus.state === 'synced'
    ? 'Cloud Synced'
    : 'Cloud Sync';

  const syncNeedsAttention =
    syncStatus?.state === 'conflict' ||
    syncStatus?.state === 'error' ||
    syncStatus?.state === 'account_mismatch';

  return (
    <div className="relative z-10 min-h-screen w-full">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Desktop Floating Left Navigation Rail (>= 768px) */}
      <aside
        aria-label="Primary Navigation"
        className="fixed left-4 top-4 bottom-4 z-30 hidden w-20 flex-col items-center justify-between overflow-y-auto no-scrollbar rounded-[28px] py-5 md:flex lg:w-56 lg:items-stretch lg:px-4 glass-dock"
      >
        <div className="flex flex-col gap-6">
          {/* Brand */}
          <div className="flex items-center justify-center gap-3 px-1 lg:justify-start">
            <div
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl font-bold text-lg shadow-sm"
              style={{
                backgroundColor: theme.primary,
                color: onPrimary,
              }}
            >
              E
            </div>
            <div className="hidden min-w-0 lg:block">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-lg font-bold tracking-tight" style={{ color: theme.textPrimary }}>
                  Etcha
                </span>
                {isSupporter && supporterBadgeEnabled && (
                  <span title="Supporter" aria-label="Supporter" className="text-sm">
                    💎
                  </span>
                )}
              </div>
              <p className="truncate text-xs" style={{ color: theme.textSecondary }}>
                Routine Studio
              </p>
            </div>
          </div>

          {/* Nav links */}
          <nav className="flex flex-col gap-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <motion.button
                  key={item.id}
                  id={`rail_nav_${item.id}`}
                  aria-current={active ? 'page' : undefined}
                  aria-label={item.label}
                  whileHover={prefersReduced ? undefined : { x: 2 }}
                  whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                  onClick={() => onSelectTab(item.id)}
                  className="group relative flex min-h-[44px] items-center justify-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition-colors duration-150 lg:justify-start"
                  style={{
                    color: active ? accentSafe : theme.textSecondary,
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId={prefersReduced ? undefined : 'rail_nav_active'}
                      transition={timings.microSpring}
                      className="absolute inset-0 rounded-2xl"
                      style={{ backgroundColor: rgba(theme.primary, 0.14) }}
                    />
                  )}
                  <Icon className="relative z-10 h-5 w-5 shrink-0" />
                  <span className="relative z-10 hidden whitespace-nowrap lg:inline">
                    {item.label}
                  </span>
                </motion.button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Rail Actions */}
        <div className="flex flex-col gap-2.5 px-1">
          <motion.button
            whileHover={prefersReduced ? undefined : { scale: 1.02 }}
            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
            onClick={onOpenFocusTimer}
            className="flex min-h-[44px] items-center justify-center gap-2.5 rounded-2xl px-3 py-2.5 text-sm font-medium lg:justify-start glass-subtle"
            style={{
              color: focusActive ? accentSafe : theme.textPrimary,
            }}
            title="Focus Timer"
          >
            <Timer className="h-5 w-5 shrink-0" />
            <span className="hidden whitespace-nowrap lg:inline">
              {focusActive ? 'Focus Running' : 'Focus Timer'}
            </span>
          </motion.button>

          <motion.button
            whileHover={prefersReduced ? undefined : { scale: 1.02 }}
            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
            onClick={onOpenSync}
            aria-label={syncLabel}
            className="flex min-h-[44px] items-center justify-center gap-2.5 rounded-2xl px-3 py-2.5 text-sm font-medium lg:justify-start glass-subtle"
            style={{
              color: syncNeedsAttention
                ? theme.isDark
                  ? '#F87171'
                  : '#B91C1C'
                : theme.textPrimary,
            }}
            title="Cross-Device Sync"
          >
            <Cloud className="h-5 w-5 shrink-0" />
            <span className="hidden whitespace-nowrap lg:inline truncate">
              {syncLabel}
            </span>
          </motion.button>

          {!isInstalled && (isInstallable || isIOS) && (
            <motion.button
              whileHover={prefersReduced ? undefined : { scale: 1.02 }}
              whileTap={prefersReduced ? undefined : { scale: 0.96 }}
              onClick={() => (isInstallable ? void install() : setShowIOSGuide(true))}
              className="flex min-h-[44px] items-center justify-center gap-2.5 rounded-2xl px-3 py-2 text-xs font-medium lg:justify-start glass-subtle"
              style={{ color: theme.textSecondary }}
              title="Install Etcha App"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span className="hidden whitespace-nowrap lg:inline">Install App</span>
            </motion.button>
          )}

          <motion.button
            whileHover={prefersReduced ? undefined : { scale: 1.03, y: -1 }}
            whileTap={prefersReduced ? undefined : { scale: 0.95 }}
            onClick={onNewHabit}
            className="theme-cta flex min-h-[46px] items-center justify-center gap-2 rounded-2xl px-3 py-2.5 text-sm font-semibold shadow-md"
            title="New Habit"
          >
            <Plus className="h-5 w-5 shrink-0" />
            <span className="hidden whitespace-nowrap lg:inline">New Habit</span>
          </motion.button>
        </div>
      </aside>

      {/* Main Content Container */}
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto min-h-screen w-full min-w-0 overflow-x-hidden px-4 pt-4 pb-36 md:pl-28 md:pr-6 md:pt-6 md:pb-10 lg:pl-[268px] lg:pr-8 focus:outline-none"
      >
        {!isOnline && (
          <div
            role="status"
            aria-live="polite"
            className="mb-3 flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-xs font-medium glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            <div className="flex items-center gap-2">
              <WifiOff className="h-4 w-4 shrink-0" style={{ color: accentSafe }} aria-hidden="true" />
              <span>
                Offline Mode — All habits and logs are saved locally
                {syncStatus && syncStatus.pendingCount > 0
                  ? ` (${syncStatus.pendingCount} cloud change${syncStatus.pendingCount === 1 ? '' : 's'} queued).`
                  : ' on this device.'}
              </span>
            </div>
          </div>
        )}

        {needRefresh && (
          <div
            role="status"
            aria-live="polite"
            className="mb-3 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl px-4 py-2.5 text-xs glass-elevated"
            style={{ color: theme.textPrimary }}
          >
            <div className="flex items-center gap-2 font-medium">
              <RefreshCw className="h-4 w-4 shrink-0" style={{ color: accentSafe }} aria-hidden="true" />
              <span>A new version of Etcha is ready. Reload when convenient so active edits or timers stay safe.</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => void applyUpdate()}
                className="min-h-[34px] rounded-xl px-3 py-1 text-xs font-bold disabled:opacity-50"
                style={{ backgroundColor: theme.primary, color: onPrimary }}
              >
                {isUpdating ? 'Updating...' : 'Reload safely'}
              </button>
              <button
                type="button"
                onClick={dismissNeedRefresh}
                aria-label="Dismiss update notification"
                className="flex h-8 w-8 items-center justify-center rounded-xl glass-subtle"
                style={{ color: theme.textSecondary }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {!needRefresh && offlineReady && (
          <div
            role="status"
            aria-live="polite"
            className="mb-3 flex items-center justify-between gap-2 rounded-2xl px-4 py-2 text-xs glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            <div className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: accentSafe }} aria-hidden="true" />
              <span>Etcha is cached for offline use on this device.</span>
            </div>
            <button
              type="button"
              onClick={dismissOfflineReady}
              aria-label="Dismiss offline ready notification"
              className="flex h-7 w-7 items-center justify-center rounded-lg glass-subtle"
              style={{ color: theme.textSecondary }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.992 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.992 }}
            transition={{ duration: prefersReduced ? 0.01 : timings.normalMs / 1000, ease: [0.16, 1, 0.3, 1] }}
          >
            {children}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Mobile Floating Primary + Quick Actions & Liquid Glass Bottom Dock (< 768px) */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex flex-col items-center px-4 pb-[max(10px,env(safe-area-inset-bottom))] md:hidden">
        <div className="mb-2 flex w-full max-w-md items-center justify-end gap-2">
          {(syncNeedsAttention || (syncStatus && syncStatus.pendingCount > 0)) && (
            <motion.button
              whileTap={prefersReduced ? undefined : { scale: 0.94 }}
              onClick={onOpenSync}
              aria-label={syncLabel}
              className="pointer-events-auto flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow-lg glass-dock"
              style={{
                color: syncNeedsAttention
                  ? theme.isDark
                    ? '#F87171'
                    : '#B91C1C'
                  : theme.textPrimary,
              }}
            >
              <Cloud className="h-3.5 w-3.5 shrink-0" />
              <span>{syncStatus?.state === 'offline_queued' ? `Queued (${syncStatus.pendingCount})` : 'Sync'}</span>
            </motion.button>
          )}

          {!isInstalled && (isInstallable || isIOS) && (
            <motion.button
              whileTap={prefersReduced ? undefined : { scale: 0.94 }}
              onClick={() => (isInstallable ? void install() : setShowIOSGuide(true))}
              className="pointer-events-auto flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow-lg glass-dock"
              style={{ color: theme.textPrimary }}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install</span>
            </motion.button>
          )}

          <motion.button
            whileTap={prefersReduced ? undefined : { scale: 0.94 }}
            onClick={onOpenFocusTimer}
            aria-label={focusActive ? 'Focus Timer Running' : 'Open Focus Timer'}
            className="pointer-events-auto flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow-lg glass-dock"
            style={{ color: focusActive ? accentSafe : theme.textPrimary }}
          >
            <Timer className="h-3.5 w-3.5 shrink-0" />
            <span>{focusActive ? 'Focusing' : 'Focus'}</span>
          </motion.button>

          <motion.button
            whileHover={prefersReduced ? undefined : { scale: 1.06 }}
            whileTap={prefersReduced ? undefined : { scale: 0.9 }}
            onClick={onNewHabit}
            aria-label="Create new habit"
            className="theme-cta pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full shadow-xl"
          >
            <Plus className="h-5 w-5" />
          </motion.button>
        </div>

        <nav
          aria-label="Mobile Navigation"
          className="pointer-events-auto grid w-full max-w-md grid-cols-4 items-center rounded-[24px] px-2 py-1 glass-dock"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <motion.button
                key={item.id}
                id={`nav_${item.id}`}
                aria-current={active ? 'page' : undefined}
                whileTap={prefersReduced ? undefined : { scale: 0.92 }}
                onClick={() => onSelectTab(item.id)}
                className="relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-2xl py-1 transition-colors duration-150"
                style={{
                  color: active ? accentSafe : theme.textSecondary,
                }}
              >
                {active && (
                  <motion.span
                    layoutId={prefersReduced ? undefined : 'mobile_nav_active'}
                    transition={timings.microSpring}
                    className="absolute inset-0 rounded-2xl"
                    style={{ backgroundColor: rgba(theme.primary, 0.14) }}
                  />
                )}
                <Icon className="relative z-10 h-5 w-5" />
                <span className="relative z-10 text-[11px] font-medium whitespace-nowrap">
                  {item.label}
                </span>
              </motion.button>
            );
          })}
        </nav>
      </div>

      {/* iOS Install Guide Modal */}
      <AnimatePresence>
        {showIOSGuide && (
          <MotionBackdrop
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
            onClick={() => setShowIOSGuide(false)}
          >
            <MotionDialogPanel
              panelRef={iosDialogRef}
              ariaLabelledBy="ios-install-title"
              className="w-full max-w-sm rounded-3xl p-6 glass-modal"
            >
              <h3
                id="ios-install-title"
                className="text-lg font-bold"
                style={{ color: theme.textPrimary }}
              >
                Install Etcha on iPhone / iPad
              </h3>
              <p className="mt-2 text-sm leading-relaxed" style={{ color: theme.textSecondary }}>
                1. Tap the <strong>Share</strong> button in your Safari toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="theme-cta mt-5 w-full rounded-2xl py-2.5 text-sm font-semibold"
              >
                Got it
              </button>
            </MotionDialogPanel>
          </MotionBackdrop>
        )}
      </AnimatePresence>
    </div>
  );
});
