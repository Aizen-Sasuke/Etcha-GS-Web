import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AnimationRefreshRate,
  FocusSessionState,
  FontKey,
  GlassRenderMode,
  HabitEntry,
  LocalSnapshot,
  MainTab,
  ParsedBackupPreview,
  PreferencesMap,
  SyncStatusSnapshot,
  Tracker,
} from './types/etcha';
import {
  DEFAULT_PREFERENCES,
  UndoMutationRecord,
  applyBackupImport,
  applyOnboardingSelection,
  clearDemoData,
  completeFocusSessionAtomically,
  createCheckInUndoCoordinator,
  createLocalSnapshot,
  db,
  deleteHabitEntry,
  deleteLocalSnapshot,
  deleteTrackerAndEntries,
  initializeDatabase,
  parseBackupJson,
  persistFocusSessionState,
  reloadDemoHabit,
  saveJournalEntry,
  saveTrackerRecord,
  saveTrackersBulk,
  setPreference,
  setPreferencesBulk,
  toggleEntryMood,
  upsertHabitEntry,
} from './db/database';
import {
  cancelCloudAccountSwitch,
  confirmCloudAccountSwitch,
  ensureCloudSyncLoaded,
  getDeferredSyncSnapshot,
  resolveCloudConflict,
  setDeferredSyncDataAppliedListener,
  startDeferredCloudSync,
  stopDeferredCloudSync,
  subscribeDeferredSync,
  triggerCloudSyncNow,
} from './services/cloudSyncLoader';
import { ThemeProvider } from './theme/ThemeProvider';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { OpticalGlassFilters } from './components/OpticalGlassFilters';
import { CelebrationCanvas } from './components/CelebrationCanvas';
import { NavShell } from './components/NavShell';
import { CheckInFeedbackBanner, HomeView } from './components/HomeView';
import { computeTrackerMetrics, getEffectiveTodayDate } from './utils/habits';
import {
  playFocusChime,
  requestNotificationPermissionSafe,
  triggerNotification,
} from './utils/celebrations';
import {
  advanceFocusSession,
  createDefaultFocusSession,
  formatFocusDisplay,
  normalizeFocusSession,
} from './utils/focusTimer';
import {
  evaluateDueReminders,
  pruneFiredReminderKeys,
} from './utils/reminders';
import { decodeSyncInput, SYNC_HASH_PREFIX } from './utils/syncLink';
import {
  OnboardingSelection,
  shouldShowFirstRunOnboarding,
} from './utils/onboarding';
import { BurstIntensity, evaluateCheckInFeedback } from './utils/motion';
import { usePrefersReducedMotion } from './hooks/usePrefersReducedMotion';
import { lazyWithRetry } from './utils/lazyWithRetry';

const AnalyticsView = lazyWithRetry(() =>
  import('./components/AnalyticsView').then((m) => ({ default: m.AnalyticsView }))
);
const HistoryView = lazyWithRetry(() =>
  import('./components/HistoryView').then((m) => ({ default: m.HistoryView }))
);
const SettingsView = lazyWithRetry(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const ThemeStudioModal = lazyWithRetry(() =>
  import('./components/modals/ThemeStudioModal').then((m) => ({
    default: m.ThemeStudioModal,
  }))
);
const TypographyStudioModal = lazyWithRetry(() =>
  import('./components/modals/TypographyStudioModal').then((m) => ({
    default: m.TypographyStudioModal,
  }))
);
const HabitEditorModal = lazyWithRetry(() =>
  import('./components/modals/HabitEditorModal').then((m) => ({
    default: m.HabitEditorModal,
  }))
);
const DayDetailSheet = lazyWithRetry(() =>
  import('./components/modals/DayDetailSheet').then((m) => ({
    default: m.DayDetailSheet,
  }))
);
const DailyJournalModal = lazyWithRetry(() =>
  import('./components/modals/DailyJournalModal').then((m) => ({
    default: m.DailyJournalModal,
  }))
);
const FocusTimerSheet = lazyWithRetry(() =>
  import('./components/modals/FocusTimerSheet').then((m) => ({
    default: m.FocusTimerSheet,
  }))
);
const BackupModal = lazyWithRetry(() =>
  import('./components/modals/BackupModal').then((m) => ({ default: m.BackupModal }))
);
const CrossDeviceSyncModal = lazyWithRetry(() =>
  import('./components/modals/CrossDeviceSyncModal').then((m) => ({
    default: m.CrossDeviceSyncModal,
  }))
);
const SupporterVaultModal = lazyWithRetry(() =>
  import('./components/modals/SupporterVaultModal').then((m) => ({
    default: m.SupporterVaultModal,
  }))
);
const OnboardingModal = lazyWithRetry(() =>
  import('./components/modals/OnboardingModal').then((m) => ({
    default: m.OnboardingModal,
  }))
);
const ArchivedHabitsModal = lazyWithRetry(() =>
  import('./components/modals/UtilityModals').then((m) => ({
    default: m.ArchivedHabitsModal,
  }))
);
const PastLogModal = lazyWithRetry(() =>
  import('./components/modals/UtilityModals').then((m) => ({
    default: m.PastLogModal,
  }))
);
const VacationModeModal = lazyWithRetry(() =>
  import('./components/modals/UtilityModals').then((m) => ({
    default: m.VacationModeModal,
  }))
);

const TabLoadingFallback: React.FC = () => (
  <div
    role="status"
    aria-live="polite"
    className="mx-auto max-w-6xl rounded-3xl p-8 text-center glass-card text-xs font-medium opacity-75"
  >
    Loading view...
  </div>
);

export default function App() {
  const prefersReduced = usePrefersReducedMotion();
  const [ready, setReady] = useState(false);
  const [trackers, setTrackers] = useState<Tracker[]>([]);
  const [entries, setEntries] = useState<HabitEntry[]>([]);
  const [prefs, setPrefs] = useState<PreferencesMap>(DEFAULT_PREFERENCES);
  const [snapshots, setSnapshots] = useState<LocalSnapshot[]>([]);
  const [activeTab, setActiveTab] = useState<MainTab>('home');
  const [analyticsSubTab, setAnalyticsSubTab] = useState<'overview' | 'heatmap' | 'insights'>('overview');

  // Celebrations, Errors, Sync & Undo
  const [burstKey, setBurstKey] = useState(0);
  const [burstAccent, setBurstAccent] = useState<string | null>(null);
  const [burstIntensity, setBurstIntensity] = useState<BurstIntensity>('goal');
  const [checkInFeedback, setCheckInFeedback] =
    useState<CheckInFeedbackBanner | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const [dbError, setDbError] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot>(() =>
    getDeferredSyncSnapshot()
  );
  const checkInCoordinatorRef = useRef(createCheckInUndoCoordinator());
  const [undoState, setUndoState] = useState<UndoMutationRecord | null>(null);

  // Modals
  const [showThemeStudio, setShowThemeStudio] = useState(false);
  const [showTypographyStudio, setShowTypographyStudio] = useState(false);
  const [habitEditorTarget, setHabitEditorTarget] = useState<Tracker | null | undefined>(
    undefined
  ); // undefined = closed, null = create new, Tracker = edit
  const [dayDetailTarget, setDayDetailTarget] = useState<{
    tracker: Tracker;
    dateString: string;
  } | null>(null);
  const [journalDateTarget, setJournalDateTarget] = useState<string | null>(null);
  const [showFocusTimer, setShowFocusTimer] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [incomingSyncPreview, setIncomingSyncPreview] =
    useState<ParsedBackupPreview | null>(null);
  const [showSupporterVault, setShowSupporterVault] = useState(false);
  const [showArchivedModal, setShowArchivedModal] = useState(false);
  const [showVacationModal, setShowVacationModal] = useState(false);
  const [showPastLogModal, setShowPastLogModal] = useState(false);
  const [showOnboardingReview, setShowOnboardingReview] = useState(false);

  // Focus Session State
  const [focusSession, setFocusSession] = useState<FocusSessionState>(() =>
    createDefaultFocusSession('sample_mindful')
  );
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const trackersRef = useRef(trackers);
  trackersRef.current = trackers;
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const focusSessionRef = useRef(focusSession);
  focusSessionRef.current = focusSession;
  const focusSyncInFlightRef = useRef(false);
  const lastFocusCheckpointSecRef = useRef(-1);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        clearTimeout(feedbackTimerRef.current);
      }
      if (undoTimerRef.current !== null) {
        clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const scheduleUndoBannerAutoHide = useCallback(() => {
    if (undoTimerRef.current !== null) {
      clearTimeout(undoTimerRef.current);
    }
    undoTimerRef.current = window.setTimeout(() => {
      setUndoState(null);
      undoTimerRef.current = null;
    }, 10000);
  }, []);

  const reportDbError = useCallback((err: unknown, fallback: string) => {
    const message = err instanceof Error && err.message ? err.message : fallback;
    setDbError(message);
  }, []);

  const reloadFromDb = useCallback(
    async (options?: { seedOnEmpty?: boolean }) => {
      const data = await initializeDatabase(options);
      setTrackers(data.trackers);
      setEntries(data.entries);
      setPrefs(data.preferences);
      prefsRef.current = data.preferences;
      trackersRef.current = data.trackers;
      setSnapshots(data.snapshots);
      return data;
    },
    []
  );

  useEffect(() => {
    setDeferredSyncDataAppliedListener(() => reloadFromDb({ seedOnEmpty: false }));
    const unsubSync = subscribeDeferredSync(setSyncStatus);

    void reloadFromDb({ seedOnEmpty: false })
      .then(async (data) => {
        const fallbackTrackerId =
          data.preferences.selected_tracker_id ||
          data.trackers.find((t) => !t.isArchived)?.id ||
          data.trackers[0]?.id ||
          'sample_mindful';
        if (data.preferences.active_focus_session_json) {
          try {
            const raw = JSON.parse(data.preferences.active_focus_session_json);
            const nowMs = Date.now();
            const normalized = normalizeFocusSession(raw, fallbackTrackerId, nowMs);
            const res = advanceFocusSession(normalized, nowMs);

            if (res.completions.length > 0) {
              const totalMinutes = res.completions.reduce((sum, c) => sum + c.minutes, 0);
              const rollover = parseInt(data.preferences.day_rollover_hour || '0', 10) || 0;
              const todayStr = getEffectiveTodayDate(rollover);
              const persisted = await completeFocusSessionAtomically({
                trackerId: normalized.trackerId,
                dateString: todayStr,
                minutes: totalMinutes,
                completionCount: res.completions.length,
                nextSession: res.nextSession,
              });
              setEntries(persisted.entries);
              focusSessionRef.current = res.nextSession;
              setFocusSession(res.nextSession);
              lastFocusCheckpointSecRef.current = res.nextSession.elapsedSeconds;
              playFocusChime();
              triggerNotification(
                res.nextSession.mode === 'pomodoro' && res.nextSession.phase === 'break'
                  ? 'Focus Phase Complete!'
                  : 'Focus Countdown Complete!',
                'Recovered and logged your completed focus session.',
                `etcha-focus-recover-${nowMs}`
              );
            } else {
              focusSessionRef.current = res.nextSession;
              setFocusSession(res.nextSession);
              lastFocusCheckpointSecRef.current = res.nextSession.elapsedSeconds;
              if (res.breakCompleted) {
                void persistFocusSessionState(res.nextSession).catch(() => {});
                playFocusChime();
                triggerNotification(
                  'Break Complete!',
                  'Ready for your next focus cycle.',
                  `etcha-break-recover-${nowMs}`
                );
              } else if (res.didAdvance) {
                void persistFocusSessionState(res.nextSession).catch(() => {});
              }
            }
          } catch {
            // ignore malformed saved session
          }
        } else {
          const initialSession = createDefaultFocusSession(fallbackTrackerId);
          focusSessionRef.current = initialSession;
          setFocusSession(initialSession);
        }
        void startDeferredCloudSync();
        setReady(true);
      })
      .catch((err) => {
        reportDbError(err, 'Unable to initialize local database.');
        void startDeferredCloudSync();
        setReady(true);
      });

    return () => {
      unsubSync();
      setDeferredSyncDataAppliedListener(null);
      stopDeferredCloudSync();
    };
  }, [reloadFromDb, reportDbError]);

  // Detect incoming #etcha-sync=... URL hash from QR / link transfer
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash || !hash.includes(SYNC_HASH_PREFIX)) return;
    void (async () => {
      try {
        const jsonText = await decodeSyncInput(hash);
        const preview = parseBackupJson(jsonText);
        setIncomingSyncPreview(preview);
        setShowSyncModal(true);
      } catch {
        // ignore malformed hash payload
      } finally {
        window.history.replaceState(
          null,
          '',
          window.location.pathname + window.location.search
        );
      }
    })();
  }, []);

  // Preference helpers with safe rollback against stale refs
  const updatePref = useCallback(
    async <K extends keyof PreferencesMap>(key: K, value: PreferencesMap[K]) => {
      const prevValue = prefsRef.current[key];
      prefsRef.current = { ...prefsRef.current, [key]: value };
      setPrefs((prev) => ({ ...prev, [key]: value }));
      try {
        await setPreference(key, value);
        setDbError(null);
      } catch (err) {
        if (prefsRef.current[key] === value) {
          prefsRef.current = { ...prefsRef.current, [key]: prevValue };
          setPrefs((prev) => ({ ...prev, [key]: prevValue }));
        }
        reportDbError(err, 'Unable to save preference.');
      }
    },
    [reportDbError]
  );

  const updatePrefsBulk = useCallback(
    async (
      updates: Partial<PreferencesMap>,
      fallbackMessage: string,
      rethrowOnError = false
    ) => {
      const prevSnapshot: Record<string, string> = {};
      for (const k of Object.keys(updates) as (keyof PreferencesMap)[]) {
        prevSnapshot[k] = prefsRef.current[k];
      }
      prefsRef.current = { ...prefsRef.current, ...updates };
      setPrefs((prev) => ({ ...prev, ...updates }));
      try {
        await setPreferencesBulk(updates);
        setDbError(null);
      } catch (err) {
        const rollback: Record<string, string> = {};
        for (const k of Object.keys(updates) as (keyof PreferencesMap)[]) {
          if (prefsRef.current[k] === updates[k]) {
            rollback[k] = prevSnapshot[k];
          }
        }
        if (Object.keys(rollback).length > 0) {
          const rollbackPatch = rollback as Partial<PreferencesMap>;
          prefsRef.current = { ...prefsRef.current, ...rollbackPatch };
          setPrefs((prev) => ({ ...prev, ...rollbackPatch }));
        }
        reportDbError(err, fallbackMessage);
        if (rethrowOnError) {
          throw err;
        }
      }
    },
    [reportDbError]
  );

  const selectedTracker = useMemo(() => {
    const active = trackers.filter((t) => !t.isArchived);
    return (
      active.find((t) => t.id === prefs.selected_tracker_id) ??
      active[0] ??
      trackers[0] ??
      null
    );
  }, [trackers, prefs.selected_tracker_id]);

  const archivedTrackers = useMemo(
    () => trackers.filter((t) => t.isArchived),
    [trackers]
  );

  const triggerCelebration = useCallback(
    (accentColor?: string | null, intensity: BurstIntensity = 'goal') => {
      if (prefs.celebrations_enabled === 'false' || intensity === 'none') return;
      setBurstAccent(accentColor ?? null);
      setBurstIntensity(intensity);
      setBurstKey((k) => k + 1);
    },
    [prefs.celebrations_enabled]
  );

  // Upsert entry for (trackerId, dateString)
  const upsertEntry = useCallback(
    async (
      trackerId: string,
      dateString: string,
      count: number,
      notes: string | null
    ) => {
      try {
        checkInCoordinatorRef.current.invalidateForEntry(trackerId, dateString);
        setUndoState(checkInCoordinatorRef.current.getUndo());
        const { entries: nextEntries } = await upsertHabitEntry(
          trackerId,
          dateString,
          count,
          notes
        );
        setEntries(nextEntries);
        setDbError(null);
      } catch (err) {
        reportDbError(err, 'Unable to save habit entry.');
        throw err;
      }
    },
    [reportDbError]
  );

  // Quick check-in for today (reads persisted DB state atomically inside serialized tx)
  const handleQuickCheckIn = useCallback(
    async (tracker: Tracker, moodOverride?: string | null) => {
      const activePrefs = prefsRef.current;
      const rollover = parseInt(activePrefs.day_rollover_hour || '0', 10) || 0;
      const todayStr = getEffectiveTodayDate(rollover);

      const priorEntries = entriesRef.current;
      const prevMetrics = computeTrackerMetrics(tracker, priorEntries, activePrefs);
      const hadPriorActivity = priorEntries.some(
        (e) => e.trackerId === tracker.id && e.count > 0 && e.dateString < todayStr
      );

      try {
        const { entries: nextEntries, undoRecord } =
          await checkInCoordinatorRef.current.checkIn(
            tracker,
            todayStr,
            moodOverride
          );
        setEntries(nextEntries);
        setUndoState(undoRecord);
        if (undoRecord) scheduleUndoBannerAutoHide();
        setDbError(null);

        const nextMetrics = computeTrackerMetrics(tracker, nextEntries, activePrefs);
        const feedback = evaluateCheckInFeedback({
          tracker,
          prevCount: prevMetrics.todayCount,
          nextCount: nextMetrics.todayCount,
          prevStreak: prevMetrics.currentStreak,
          nextStreak: nextMetrics.currentStreak,
          hadPriorActivity,
          celebrationsEnabled: activePrefs.celebrations_enabled !== 'false',
        });

        if (feedback.burstIntensity !== 'none') {
          triggerCelebration(tracker.accentColor, feedback.burstIntensity);
        }

        if (feedback.message) {
          if (feedbackTimerRef.current !== null) {
            clearTimeout(feedbackTimerRef.current);
          }
          setCheckInFeedback({
            id: Date.now(),
            kind: feedback.kind,
            message: feedback.message,
            milestoneValue: feedback.milestoneValue,
          });
          feedbackTimerRef.current = window.setTimeout(() => {
            setCheckInFeedback(null);
            feedbackTimerRef.current = null;
          }, 4200);
        }
      } catch (err) {
        reportDbError(err, 'Unable to record check-in.');
      }
    },
    [reportDbError, scheduleUndoBannerAutoHide, triggerCelebration]
  );

  const handleStepCheckIn = useCallback(
    async (tracker: Tracker, delta: number) => {
      const activePrefs = prefsRef.current;
      const rollover = parseInt(activePrefs.day_rollover_hour || '0', 10) || 0;
      const todayStr = getEffectiveTodayDate(rollover);
      try {
        const { entries: nextEntries, undoRecord } =
          await checkInCoordinatorRef.current.step(tracker, todayStr, delta);
        setEntries(nextEntries);
        setUndoState(undoRecord);
        if (undoRecord) scheduleUndoBannerAutoHide();
        setDbError(null);
      } catch (err) {
        reportDbError(err, 'Unable to adjust today check-in count.');
      }
    },
    [reportDbError, scheduleUndoBannerAutoHide]
  );

  const handleBatchCompleteDue = useCallback(
    async (dueTrackers: Tracker[]) => {
      if (dueTrackers.length === 0) return;
      const activePrefs = prefsRef.current;
      const rollover = parseInt(activePrefs.day_rollover_hour || '0', 10) || 0;
      const todayStr = getEffectiveTodayDate(rollover);
      try {
        const { completedCount, entries: nextEntries, undoRecord } =
          await checkInCoordinatorRef.current.batchCheckIn(dueTrackers, todayStr);
        setEntries(nextEntries);
        setUndoState(undoRecord);
        if (undoRecord) scheduleUndoBannerAutoHide();
        setDbError(null);
        if (completedCount > 0) {
          triggerCelebration(dueTrackers[0]?.accentColor, 'goal');
          if (feedbackTimerRef.current !== null) {
            clearTimeout(feedbackTimerRef.current);
          }
          setCheckInFeedback({
            id: Date.now(),
            kind: 'goal_reached',
            message: `Completed ${completedCount} scheduled habit${completedCount === 1 ? '' : 's'} for today!`,
            milestoneValue: null,
          });
          feedbackTimerRef.current = window.setTimeout(() => {
            setCheckInFeedback(null);
            feedbackTimerRef.current = null;
          }, 4200);
        }
      } catch (err) {
        reportDbError(err, 'Unable to complete scheduled habits.');
      }
    },
    [reportDbError, scheduleUndoBannerAutoHide, triggerCelebration]
  );

  const handleUndoLastCheckIn = useCallback(async () => {
    try {
      const result = await checkInCoordinatorRef.current.undo();
      if (!result) return;
      if (undoTimerRef.current !== null) {
        clearTimeout(undoTimerRef.current);
        undoTimerRef.current = null;
      }
      setEntries(result.entries);
      setUndoState(checkInCoordinatorRef.current.getUndo());
      setDbError(null);
    } catch (err) {
      setUndoState(checkInCoordinatorRef.current.getUndo());
      reportDbError(err, 'Unable to undo last check-in.');
    }
  }, [reportDbError]);

  const handleDismissUndo = useCallback(() => {
    if (undoTimerRef.current !== null) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    checkInCoordinatorRef.current.clearUndo();
    setUndoState(null);
  }, []);

  const handleSelectMoodToday = useCallback(
    async (emoji: string) => {
      if (!selectedTracker) return;
      const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
      const todayStr = getEffectiveTodayDate(rollover);
      try {
        checkInCoordinatorRef.current.invalidateForEntry(
          selectedTracker.id,
          todayStr
        );
        setUndoState(checkInCoordinatorRef.current.getUndo());
        const { entries: nextEntries } = await toggleEntryMood(
          selectedTracker.id,
          todayStr,
          emoji
        );
        setEntries(nextEntries);
        setDbError(null);
      } catch (err) {
        reportDbError(err, 'Unable to save mood tag.');
      }
    },
    [prefs.day_rollover_hour, reportDbError, selectedTracker]
  );

  // Focus Timer persistence & wall-clock background sync
  const updateFocusSession = useCallback(
    (next: FocusSessionState) => {
      focusSessionRef.current = next;
      setFocusSession(next);
      lastFocusCheckpointSecRef.current = next.elapsedSeconds;
      void persistFocusSessionState(next).catch((err) =>
        reportDbError(err, 'Unable to persist focus timer state.')
      );
    },
    [reportDbError]
  );

  const handleCompleteFocusSession = useCallback(
    async (
      trackerId: string,
      minutes: number,
      nextSession: FocusSessionState
    ) => {
      const target = trackersRef.current.find((t) => t.id === trackerId);
      const rollover = parseInt(prefsRef.current.day_rollover_hour || '0', 10) || 0;
      const todayStr = getEffectiveTodayDate(rollover);
      try {
        checkInCoordinatorRef.current.invalidateForEntry(trackerId, todayStr);
        setUndoState(checkInCoordinatorRef.current.getUndo());
        const { entries: nextEntries } = await completeFocusSessionAtomically({
          trackerId,
          dateString: todayStr,
          minutes,
          completionCount: 1,
          nextSession,
        });
        setEntries(nextEntries);
        focusSessionRef.current = nextSession;
        setFocusSession(nextSession);
        lastFocusCheckpointSecRef.current = nextSession.elapsedSeconds;
        setDbError(null);
        if (target) {
          triggerCelebration(target.accentColor);
        }
      } catch (err) {
        reportDbError(err, 'Unable to log completed focus session.');
        throw err;
      }
    },
    [reportDbError, triggerCelebration]
  );

  const syncRunningFocusSession = useCallback(async () => {
    const cur = focusSessionRef.current;
    if (!cur.isRunning || focusSyncInFlightRef.current) return;

    const nowMs = Date.now();
    const res = advanceFocusSession(cur, nowMs);

    if (res.completions.length > 0) {
      focusSyncInFlightRef.current = true;
      focusSessionRef.current = res.nextSession;
      setFocusSession(res.nextSession);
      lastFocusCheckpointSecRef.current = res.nextSession.elapsedSeconds;
      try {
        const totalMinutes = res.completions.reduce((sum, c) => sum + c.minutes, 0);
        const rollover = parseInt(prefsRef.current.day_rollover_hour || '0', 10) || 0;
        const todayStr = getEffectiveTodayDate(rollover);
        checkInCoordinatorRef.current.invalidateForEntry(cur.trackerId, todayStr);
        setUndoState(checkInCoordinatorRef.current.getUndo());

        const persisted = await completeFocusSessionAtomically({
          trackerId: cur.trackerId,
          dateString: todayStr,
          minutes: totalMinutes,
          completionCount: res.completions.length,
          nextSession: res.nextSession,
        });
        setEntries(persisted.entries);
        setDbError(null);
        const target = trackersRef.current.find((t) => t.id === cur.trackerId);
        if (target) {
          triggerCelebration(target.accentColor);
        }
        playFocusChime();
        triggerNotification(
          cur.mode === 'pomodoro'
            ? 'Focus Phase Complete!'
            : 'Focus Countdown Complete!',
          cur.mode === 'pomodoro' && res.nextSession.phase === 'break'
            ? 'Logged your habit. Starting a 5-minute break.'
            : 'Habit check-in logged.',
          `etcha-focus-${nowMs}`
        );
      } catch (err) {
        reportDbError(err, 'Unable to log completed focus session.');
      } finally {
        focusSyncInFlightRef.current = false;
      }
      return;
    }

    if (res.breakCompleted) {
      focusSessionRef.current = res.nextSession;
      setFocusSession(res.nextSession);
      lastFocusCheckpointSecRef.current = res.nextSession.elapsedSeconds;
      void persistFocusSessionState(res.nextSession).catch((err) =>
        reportDbError(err, 'Unable to persist focus timer state.')
      );
      playFocusChime();
      triggerNotification(
        'Break Complete!',
        'Ready for your next focus cycle.',
        `etcha-break-${nowMs}`
      );
      return;
    }

    if (res.didAdvance) {
      focusSessionRef.current = res.nextSession;
      setFocusSession(res.nextSession);
      if (
        Math.floor(res.nextSession.elapsedSeconds / 5) !==
        Math.floor(lastFocusCheckpointSecRef.current / 5)
      ) {
        lastFocusCheckpointSecRef.current = res.nextSession.elapsedSeconds;
        void persistFocusSessionState(res.nextSession).catch((err) =>
          reportDbError(err, 'Unable to persist focus timer state.')
        );
      }
    }
  }, [reportDbError, triggerCelebration]);

  useEffect(() => {
    if (!focusSession.isRunning) return;
    const timer = window.setInterval(() => {
      void syncRunningFocusSession();
    }, 1000);

    const flushBeforeHide = () => {
      const cur = focusSessionRef.current;
      if (!cur.isRunning) return;
      const res = advanceFocusSession(cur, Date.now());
      if (res.completions.length > 0 || res.breakCompleted) {
        void syncRunningFocusSession();
      } else {
        focusSessionRef.current = res.nextSession;
        lastFocusCheckpointSecRef.current = res.nextSession.elapsedSeconds;
        void persistFocusSessionState(res.nextSession).catch(() => {});
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void syncRunningFocusSession();
      } else {
        flushBeforeHide();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flushBeforeHide);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flushBeforeHide);
    };
  }, [focusSession.isRunning, syncRunningFocusSession]);

  // Keep tab title in sync with running focus session even when modal is closed
  useEffect(() => {
    if (!focusSession.isRunning) {
      document.title = 'Etcha — Habit & Routine Tracker';
      return;
    }
    const sec =
      focusSession.mode === 'stopwatch'
        ? focusSession.elapsedSeconds
        : Math.max(0, focusSession.durationSeconds - focusSession.elapsedSeconds);
    const label =
      focusSession.mode === 'pomodoro' && focusSession.phase === 'break'
        ? 'Break'
        : 'Focus';
    document.title = `${formatFocusDisplay(sec)} · ${label} — Etcha`;
  }, [
    focusSession.durationSeconds,
    focusSession.elapsedSeconds,
    focusSession.isRunning,
    focusSession.mode,
    focusSession.phase,
  ]);

  // Browser Reminder Scheduler (collision-free across global + per-habit reminders)
  const firedReminderKeysRef = useRef<Set<string>>(new Set());
  const lastReminderCheckAtRef = useRef<number | null>(null);
  useEffect(() => {
    const runReminderCheck = () => {
      const now = new Date();
      const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
      const { due, currentCalDate } = evaluateDueReminders({
        now,
        lastCheckedAtMs: lastReminderCheckAtRef.current,
        rolloverHour: rollover,
        prefs,
        trackers,
        entries,
        firedKeys: firedReminderKeysRef.current,
      });

      pruneFiredReminderKeys(firedReminderKeysRef.current, currentCalDate);
      for (const item of due) {
        firedReminderKeysRef.current.add(item.key);
        triggerNotification(item.title, item.body, item.tag);
      }
      lastReminderCheckAtRef.current = now.getTime();
    };

    runReminderCheck();
    const id = window.setInterval(runReminderCheck, 15000);
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        runReminderCheck();
      }
    };
    window.addEventListener('focus', runReminderCheck);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', runReminderCheck);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [entries, prefs, trackers]);

  // Escape closes top-most modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showPastLogModal) setShowPastLogModal(false);
      else if (showVacationModal) setShowVacationModal(false);
      else if (showArchivedModal) setShowArchivedModal(false);
      else if (showSupporterVault) setShowSupporterVault(false);
      else if (showSyncModal) {
        setShowSyncModal(false);
        setIncomingSyncPreview(null);
      } else if (showBackupModal) setShowBackupModal(false);
      else if (showFocusTimer) setShowFocusTimer(false);
      else if (journalDateTarget) setJournalDateTarget(null);
      else if (dayDetailTarget) setDayDetailTarget(null);
      else if (habitEditorTarget !== undefined) setHabitEditorTarget(undefined);
      else if (showTypographyStudio) setShowTypographyStudio(false);
      else if (showThemeStudio) setShowThemeStudio(false);
      else if (showOnboardingReview) setShowOnboardingReview(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    dayDetailTarget,
    habitEditorTarget,
    journalDateTarget,
    showArchivedModal,
    showBackupModal,
    showFocusTimer,
    showOnboardingReview,
    showPastLogModal,
    showSupporterVault,
    showSyncModal,
    showThemeStudio,
    showTypographyStudio,
    showVacationModal,
  ]);

  // Tracker CRUD
  const handleSaveTracker = async (saved: Tracker) => {
    try {
      const exists = trackers.some((t) => t.id === saved.id);
      const nextOrder = exists
        ? saved.sortOrder
        : trackers.reduce((max, t) => Math.max(max, t.sortOrder), -1) + 1;
      const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
      const effectiveToday = getEffectiveTodayDate(rollover);
      const toPut: Tracker = {
        ...saved,
        sortOrder: nextOrder,
        createdDate: saved.createdDate ?? effectiveToday,
      };
      const nextList = await saveTrackerRecord(toPut);
      setTrackers(nextList);
      if (!exists) {
        await updatePref('selected_tracker_id', toPut.id);
      }
      setDbError(null);
      setHabitEditorTarget(undefined);
    } catch (err) {
      reportDbError(err, 'Unable to save habit.');
      throw err;
    }
  };

  const handleArchiveToggle = async (tracker: Tracker) => {
    try {
      const nextList = await saveTrackerRecord({
        ...tracker,
        isArchived: !tracker.isArchived,
      });
      setTrackers(nextList);
      if (!tracker.isArchived && prefs.selected_tracker_id === tracker.id) {
        const nextActive = nextList.find((t) => !t.isArchived)?.id ?? '';
        await updatePref('selected_tracker_id', nextActive);
      }
      setDbError(null);
      setHabitEditorTarget(undefined);
    } catch (err) {
      reportDbError(err, 'Unable to update archive status.');
      throw err;
    }
  };

  const handleDeleteTracker = async (tracker: Tracker) => {
    try {
      checkInCoordinatorRef.current.invalidateForEntry(tracker.id);
      setUndoState(checkInCoordinatorRef.current.getUndo());
      const { trackers: nextList, entries: nextEntries } =
        await deleteTrackerAndEntries(tracker.id);
      setTrackers(nextList);
      setEntries(nextEntries);
      if (prefs.selected_tracker_id === tracker.id) {
        const nextActive = nextList.find((t) => !t.isArchived)?.id ?? '';
        await updatePref('selected_tracker_id', nextActive);
      }
      setDbError(null);
      setHabitEditorTarget(undefined);
    } catch (err) {
      reportDbError(err, 'Unable to delete habit and its history.');
      throw err;
    }
  };

  const handleReorderTracker = useCallback(
    async (id: string, dir: -1 | 1) => {
      try {
        const active = trackersRef.current
          .filter((t) => !t.isArchived)
          .sort((a, b) => a.sortOrder - b.sortOrder);
        const idx = active.findIndex((t) => t.id === id);
        const swapIdx = idx + dir;
        if (idx < 0 || swapIdx < 0 || swapIdx >= active.length) return;
        const a = active[idx];
        const b = active[swapIdx];
        const nextList = await saveTrackersBulk([
          { ...a, sortOrder: b.sortOrder },
          { ...b, sortOrder: a.sortOrder },
        ]);
        setTrackers(nextList);
        setDbError(null);
      } catch (err) {
        reportDbError(err, 'Unable to reorder habits.');
      }
    },
    [reportDbError]
  );

  // Stable callbacks so 1s focus timer ticks never trigger rerenders in Home/Analytics/History/Settings/NavShell
  const handleSelectTracker = useCallback(
    (id: string) => {
      void updatePref('selected_tracker_id', id);
    },
    [updatePref]
  );

  const handleUpdatePrefProp = useCallback(
    <K extends keyof PreferencesMap>(k: K, v: PreferencesMap[K]) => {
      void updatePref(k, v);
    },
    [updatePref]
  );

  const handleReorderTrackerProp = useCallback(
    (id: string, dir: -1 | 1) => {
      void handleReorderTracker(id, dir);
    },
    [handleReorderTracker]
  );

  const handleQuickCheckInProp = useCallback(
    (t: Tracker, mood?: string | null) => {
      void handleQuickCheckIn(t, mood);
    },
    [handleQuickCheckIn]
  );

  const handleOpenDayDetail = useCallback((t: Tracker, ds: string) => {
    setDayDetailTarget({ tracker: t, dateString: ds });
  }, []);

  const handleOpenHabitEditor = useCallback((t?: Tracker | null) => {
    setHabitEditorTarget(t ?? null);
  }, []);

  const handleOpenNewHabit = useCallback(() => setHabitEditorTarget(null), []);
  const handleOpenArchivedModal = useCallback(() => setShowArchivedModal(true), []);
  const handleOpenJournalModal = useCallback((ds: string) => setJournalDateTarget(ds), []);
  const handleOpenFocusTimer = useCallback(() => setShowFocusTimer(true), []);
  const handleOpenSupporterVault = useCallback(() => setShowSupporterVault(true), []);
  const handleOpenThemeStudio = useCallback(() => setShowThemeStudio(true), []);
  const handleOpenTypographyStudio = useCallback(() => setShowTypographyStudio(true), []);
  const handleOpenVacationModal = useCallback(() => setShowVacationModal(true), []);
  const handleOpenBackupModal = useCallback(() => setShowBackupModal(true), []);
  const handleOpenSyncModal = useCallback(() => {
    void ensureCloudSyncLoaded().catch(() => {});
    setShowSyncModal(true);
  }, []);
  const handleOpenOnboardingReview = useCallback(() => setShowOnboardingReview(true), []);
  const handleOpenPastLogModal = useCallback(() => setShowPastLogModal(true), []);

  const handleOpenFocusTimerFromNav = useCallback(() => {
    const cur = focusSessionRef.current;
    const sel =
      trackersRef.current.find(
        (t) => !t.isArchived && t.id === prefsRef.current.selected_tracker_id
      ) ??
      trackersRef.current.find((t) => !t.isArchived) ??
      trackersRef.current[0];
    if (!cur.isRunning && cur.elapsedSeconds === 0 && sel) {
      setFocusSession((prev) => ({
        ...prev,
        trackerId: sel.id,
        durationSeconds:
          prev.mode === 'countdown'
            ? sel.defaultFocusMinutes * 60
            : prev.durationSeconds,
      }));
    }
    setShowFocusTimer(true);
  }, []);

  const handleToggleSupporterBadge = useCallback(() => {
    void updatePref(
      'supporter_badge_enabled',
      prefsRef.current.supporter_badge_enabled === 'false' ? 'true' : 'false'
    );
  }, [updatePref]);

  const handleClearDemo = useCallback(() => {
    void clearDemoData()
      .then(() => reloadFromDb({ seedOnEmpty: false }))
      .catch((err) => reportDbError(err, 'Unable to clear demo habit.'));
  }, [reloadFromDb, reportDbError]);

  const handleReloadDemo = useCallback(() => {
    void reloadDemoHabit()
      .then(() => reloadFromDb({ seedOnEmpty: false }))
      .catch((err) => reportDbError(err, 'Unable to reload demo habit.'));
  }, [reloadFromDb, reportDbError]);

  const handleDismissDemoBanner = useCallback(() => {
    void updatePref('demo_banner_dismissed', 'true');
  }, [updatePref]);

  const handleSelectMoodTodayProp = useCallback(
    (emoji: string) => {
      void handleSelectMoodToday(emoji);
    },
    [handleSelectMoodToday]
  );

  const handleUndoLastCheckInProp = useCallback(() => {
    void handleUndoLastCheckIn();
  }, [handleUndoLastCheckIn]);

  const handleStepCheckInProp = useCallback(
    (t: Tracker, delta: number) => {
      void handleStepCheckIn(t, delta);
    },
    [handleStepCheckIn]
  );

  const handleBatchCompleteDueProp = useCallback(
    (dueTrackers: Tracker[]) => {
      void handleBatchCompleteDue(dueTrackers);
    },
    [handleBatchCompleteDue]
  );

  const handleOpenAnalytics = useCallback(
    (subTab: 'overview' | 'heatmap' | 'insights' = 'overview') => {
      setAnalyticsSubTab(subTab);
      setActiveTab('analytics');
    },
    []
  );

  const handleOpenHomeTab = useCallback(() => {
    setActiveTab('home');
  }, []);

  const handleDismissFeedback = useCallback(() => setCheckInFeedback(null), []);

  const handleDeleteHistoryEntry = useCallback(
    async (entry: HabitEntry) => {
      if (entry.id === undefined) return;
      try {
        checkInCoordinatorRef.current.invalidateForEntry(
          entry.trackerId,
          entry.dateString
        );
        setUndoState(checkInCoordinatorRef.current.getUndo());
        const { entries: nextEntries } = await deleteHabitEntry(entry.id);
        setEntries(nextEntries);
        setDbError(null);
      } catch (err) {
        reportDbError(err, 'Unable to delete log entry.');
        throw err;
      }
    },
    [reportDbError]
  );

  const undoBannerProp = useMemo(
    () =>
      undoState
        ? {
            trackerTitle: undoState.trackerTitle,
            dateString: undoState.dateString,
            label: undoState.label,
          }
        : null,
    [undoState]
  );

  const hasDemoHabit = useMemo(
    () => trackers.some((t) => t.id === 'sample_mindful'),
    [trackers]
  );

  const handleFreezeDate = async (dateString: string) => {
    const currentVault = parseInt(prefsRef.current.supporter_vault_freezes || '0', 10) || 0;
    if (currentVault <= 0) return;
    const historySet = new Set(
      (prefsRef.current.streak_freeze_history || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
    historySet.add(dateString);
    const updates: Partial<PreferencesMap> = {
      streak_freeze_date: dateString,
      streak_freeze_history: Array.from(historySet).join(','),
      supporter_vault_freezes: String(Math.max(0, currentVault - 1)),
    };
    await updatePrefsBulk(updates, 'Unable to apply streak freeze.', true);
  };

  if (!ready) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#EBE4D3] text-[#131311]"
      >
        <motion.div
          initial={prefersReduced ? false : { opacity: 0.7, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: prefersReduced ? 0.01 : 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#C32021] text-xl font-bold text-white shadow-sm"
          aria-hidden="true"
        >
          E
        </motion.div>
        <div className="text-sm font-semibold">Loading Etcha...</div>
      </div>
    );
  }

  const showFirstRunOnboarding =
    !showBackupModal &&
    !showSyncModal &&
    shouldShowFirstRunOnboarding(
      prefs,
      trackers.length,
      Boolean(incomingSyncPreview)
    );

  const handleCompleteOnboarding = async (selection: OnboardingSelection) => {
    await applyOnboardingSelection(selection);
    await reloadFromDb({ seedOnEmpty: false });
    setShowOnboardingReview(false);
    setDbError(null);
    if (selection.createFirstHabitAfter) {
      setHabitEditorTarget(null);
    }
  };

  return (
    <ThemeProvider
      themeId={prefs.selected_theme}
      customPrimary={prefs.custom_primary_color}
      customBackground={prefs.custom_background_color}
      fontKey={(prefs.selected_font || 'space_grotesk') as FontKey}
      glassRenderMode={(prefs.glass_render_mode || 'auto') as GlassRenderMode}
      refreshRate={(prefs.animation_refresh_rate || '120') as AnimationRefreshRate}
    >
      <OpticalGlassFilters forceActive={showThemeStudio} />
      <AmbientBackdrop
        ambientMotionEnabled={prefs.ambient_motion_enabled === 'true'}
        paused={showThemeStudio}
      />
      <CelebrationCanvas
        burstKey={burstKey}
        burstIntensity={burstIntensity}
        accentHex={burstAccent}
      />

      <NavShell
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onNewHabit={handleOpenNewHabit}
        onOpenFocusTimer={handleOpenFocusTimerFromNav}
        onOpenSync={handleOpenSyncModal}
        focusActive={focusSession.isRunning}
        isSupporter={prefs.is_supporter === 'true'}
        supporterBadgeEnabled={prefs.supporter_badge_enabled !== 'false'}
        syncStatus={syncStatus}
      >
        {dbError && (
          <div
            role="alert"
            className="mx-auto mb-4 flex max-w-6xl items-center justify-between gap-3 rounded-2xl border border-red-600/40 bg-red-500/15 px-4 py-3 text-xs font-semibold text-red-700 dark:text-red-400"
          >
            <span>Database error: {dbError}</span>
            <button
              type="button"
              onClick={() => setDbError(null)}
              className="rounded-lg px-2 py-1 underline"
            >
              Dismiss
            </button>
          </div>
        )}
        {activeTab === 'home' && (
          <HomeView
            trackers={trackers}
            archivedCount={archivedTrackers.length}
            entries={entries}
            prefs={prefs}
            selectedTracker={selectedTracker}
            onSelectTracker={handleSelectTracker}
            onReorderTracker={handleReorderTrackerProp}
            onQuickCheckIn={handleQuickCheckInProp}
            onStepCheckIn={handleStepCheckInProp}
            onBatchCompleteDue={handleBatchCompleteDueProp}
            onOpenDayDetail={handleOpenDayDetail}
            onOpenHabitEditor={handleOpenHabitEditor}
            onOpenArchived={handleOpenArchivedModal}
            onOpenJournal={handleOpenJournalModal}
            onOpenFocusTimer={handleOpenFocusTimer}
            onOpenSupporterVault={handleOpenSupporterVault}
            onToggleSupporterBadge={handleToggleSupporterBadge}
            onClearDemo={handleClearDemo}
            onDismissDemoBanner={handleDismissDemoBanner}
            onSelectMoodToday={handleSelectMoodTodayProp}
            undoBanner={undoBannerProp}
            onUndoLastCheckIn={handleUndoLastCheckInProp}
            onDismissUndo={handleDismissUndo}
            checkInFeedback={checkInFeedback}
            onDismissFeedback={handleDismissFeedback}
            onOpenAnalytics={handleOpenAnalytics}
          />
        )}

        {activeTab === 'analytics' && (
          <Suspense fallback={<TabLoadingFallback />}>
            <AnalyticsView
              trackers={trackers}
              entries={entries}
              prefs={prefs}
              selectedTrackerId={selectedTracker?.id ?? ''}
              onSelectTracker={handleSelectTracker}
              subTab={analyticsSubTab}
              onChangeSubTab={setAnalyticsSubTab}
              onNewHabit={handleOpenNewHabit}
              onOpenHome={handleOpenHomeTab}
            />
          </Suspense>
        )}

        {activeTab === 'history' && (
          <Suspense fallback={<TabLoadingFallback />}>
            <HistoryView
              trackers={trackers}
              entries={entries}
              prefs={prefs}
              onEditEntry={handleOpenDayDetail}
              onDeleteEntry={handleDeleteHistoryEntry}
              onOpenAddPastLog={handleOpenPastLogModal}
            />
          </Suspense>
        )}

        {activeTab === 'settings' && (
          <Suspense fallback={<TabLoadingFallback />}>
            <SettingsView
              prefs={prefs}
              archivedCount={archivedTrackers.length}
              hasDemoHabit={hasDemoHabit}
              syncStatus={syncStatus}
              onUpdatePref={handleUpdatePrefProp}
              onOpenThemeStudio={handleOpenThemeStudio}
              onOpenTypographyStudio={handleOpenTypographyStudio}
              onOpenVacationModal={handleOpenVacationModal}
              onOpenArchivedModal={handleOpenArchivedModal}
              onOpenBackupModal={handleOpenBackupModal}
              onOpenSyncModal={handleOpenSyncModal}
              onOpenSupporterModal={handleOpenSupporterVault}
              onOpenOnboarding={handleOpenOnboardingReview}
              onReloadDemo={handleReloadDemo}
              onClearDemo={handleClearDemo}
              onRequestNotificationPermission={requestNotificationPermissionSafe}
            />
          </Suspense>
        )}
      </NavShell>

      {/* Modals & Sheets (lazy-loaded on demand) */}
      <Suspense fallback={null}>
        <AnimatePresence>
          {showThemeStudio && (
            <ThemeStudioModal
              prefs={prefs}
              onSelectTheme={(id) => void updatePref('selected_theme', id)}
              onUpdateGlassMode={(mode) => void updatePref('glass_render_mode', mode)}
              onUpdateRefreshRate={(hz) => void updatePref('animation_refresh_rate', hz)}
              onUpdateTabOrder={(csv) => void updatePref('theme_tab_order', csv)}
              onToggleFavorite={(id) => {
                const set = new Set(
                  (prefs.favorite_themes || '')
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                );
                if (set.has(id)) set.delete(id);
                else set.add(id);
                void updatePref('favorite_themes', Array.from(set).join(','));
              }}
              onUpdateCustomColors={(primary, bg) => {
                void updatePrefsBulk(
                  {
                    custom_primary_color: primary,
                    custom_background_color: bg,
                    selected_theme: 'custom',
                  },
                  'Unable to save custom theme colors.'
                );
              }}
              onOpenSupporterVault={() => {
                setShowThemeStudio(false);
                setShowSupporterVault(true);
              }}
              onClose={() => setShowThemeStudio(false)}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <Suspense fallback={null}>
        <AnimatePresence>
          {showTypographyStudio && (
            <TypographyStudioModal
              selectedFont={(prefs.selected_font || 'space_grotesk') as FontKey}
              onSelectFont={(f) => void updatePref('selected_font', f)}
              onClose={() => setShowTypographyStudio(false)}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <Suspense fallback={null}>
        <AnimatePresence>
          {habitEditorTarget !== undefined && (
            <HabitEditorModal
              tracker={habitEditorTarget}
              todayStr={getEffectiveTodayDate(
                parseInt(prefs.day_rollover_hour || '0', 10) || 0
              )}
              onSave={handleSaveTracker}
              onArchiveToggle={
                habitEditorTarget ? handleArchiveToggle : undefined
              }
              onDelete={
                habitEditorTarget ? handleDeleteTracker : undefined
              }
              onClose={() => setHabitEditorTarget(undefined)}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <Suspense fallback={null}>
        <AnimatePresence>
          {dayDetailTarget && (
            <DayDetailSheet
              tracker={dayDetailTarget.tracker}
              dateString={dayDetailTarget.dateString}
              entry={
                entries.find(
                  (e) =>
                    e.trackerId === dayDetailTarget.tracker.id &&
                    e.dateString === dayDetailTarget.dateString
                ) ?? null
              }
              isFrozen={
                prefs.streak_freeze_date === dayDetailTarget.dateString ||
                (prefs.streak_freeze_history || '')
                  .split(',')
                  .includes(dayDetailTarget.dateString)
              }
              vaultFreezes={parseInt(prefs.supporter_vault_freezes || '0', 10) || 0}
              onSave={(count, notes) =>
                upsertEntry(
                  dayDetailTarget.tracker.id,
                  dayDetailTarget.dateString,
                  count,
                  notes
                )
              }
              onDelete={async () => {
                const existing = entries.find(
                  (e) =>
                    e.trackerId === dayDetailTarget.tracker.id &&
                    e.dateString === dayDetailTarget.dateString
                );
                if (existing?.id === undefined) return;
                try {
                  checkInCoordinatorRef.current.invalidateForEntry(
                    dayDetailTarget.tracker.id,
                    dayDetailTarget.dateString
                  );
                  setUndoState(checkInCoordinatorRef.current.getUndo());
                  const { entries: nextEntries } = await deleteHabitEntry(existing.id);
                  setEntries(nextEntries);
                  setDbError(null);
                } catch (err) {
                  reportDbError(err, 'Unable to delete log entry.');
                  throw err;
                }
              }}
              onFreezeDate={(ds) => handleFreezeDate(ds)}
              onOpenHabitSettings={() => {
                const t = dayDetailTarget.tracker;
                setDayDetailTarget(null);
                setHabitEditorTarget(t);
              }}
              onClose={() => setDayDetailTarget(null)}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <Suspense fallback={null}>
        <AnimatePresence>
          {journalDateTarget && selectedTracker && (
            <DailyJournalModal
              tracker={selectedTracker}
              dateString={journalDateTarget}
              entries={entries}
              onSaveJournal={async (ds, notes) => {
                try {
                  checkInCoordinatorRef.current.invalidateForEntry(
                    selectedTracker.id,
                    ds
                  );
                  setUndoState(checkInCoordinatorRef.current.getUndo());
                  const { entries: nextEntries } = await saveJournalEntry(
                    selectedTracker.id,
                    ds,
                    notes
                  );
                  setEntries(nextEntries);
                  setDbError(null);
                } catch (err) {
                  reportDbError(err, 'Unable to save journal reflection.');
                  throw err;
                }
              }}
              onClose={() => setJournalDateTarget(null)}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <Suspense fallback={null}>
        <AnimatePresence>
          {showFocusTimer && (
            <FocusTimerSheet
              trackers={trackers}
              activeTracker={selectedTracker}
              session={focusSession}
              onUpdateSession={updateFocusSession}
              onCompleteSession={handleCompleteFocusSession}
              onClose={() => setShowFocusTimer(false)}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <Suspense fallback={null}>
        <AnimatePresence>
          {showBackupModal && (
            <BackupModal
              trackers={trackers}
              entries={entries}
              selectedTrackerId={selectedTracker?.id ?? ''}
              snapshots={snapshots}
              onCreateSnapshot={async (name) => {
                await createLocalSnapshot(name);
                setSnapshots(await db.snapshots.orderBy('createdAt').reverse().toArray());
              }}
              onRestoreSnapshot={async (snap) => {
                const preview = parseBackupJson(snap.payloadJson);
                await applyBackupImport(preview.payload, 'replace', {
                  snapshotLabel: `Before restoring "${snap.name}"`,
                });
                await reloadFromDb();
              }}
              onDeleteSnapshot={async (id) => {
                await deleteLocalSnapshot(id);
                setSnapshots(await db.snapshots.orderBy('createdAt').reverse().toArray());
              }}
              onApplyImport={async (preview: ParsedBackupPreview, mode) => {
                await applyBackupImport(preview.payload, mode);
                await reloadFromDb();
              }}
              onOpenSyncModal={() => setShowSyncModal(true)}
              onClose={() => setShowBackupModal(false)}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <Suspense fallback={null}>
        <AnimatePresence>
          {showSyncModal && (
            <CrossDeviceSyncModal
              initialPreview={incomingSyncPreview}
              syncStatus={syncStatus}
              onSyncNow={() => triggerCloudSyncNow({ force: true })}
              onResolveConflict={(id, choice) => resolveCloudConflict(id, choice)}
              onConfirmAccountSwitch={() => confirmCloudAccountSwitch()}
              onCancelAccountSwitch={() => cancelCloudAccountSwitch()}
              onApplyImport={async (preview: ParsedBackupPreview, mode) => {
                await applyBackupImport(preview.payload, mode);
                await reloadFromDb();
              }}
              onClose={() => {
                setShowSyncModal(false);
                setIncomingSyncPreview(null);
              }}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <Suspense fallback={null}>
        <AnimatePresence>
          {showSupporterVault && (
            <SupporterVaultModal
              prefs={prefs}
              onActivateSupporter={(tier) => {
                const bonus = tier === 'champion' ? 12 : tier === 'builder' ? 6 : 3;
                const currentFreezes =
                  parseInt(prefs.supporter_vault_freezes || '0', 10) || 0;
                void updatePrefsBulk(
                  {
                    is_supporter: 'true',
                    supporter_tier: tier,
                    supporter_badge_enabled: 'true',
                    supporter_vault_freezes: String(Math.max(currentFreezes, bonus)),
                  },
                  'Unable to save supporter activation.'
                );
                triggerCelebration(null, 'milestone');
              }}
              onToggleBadge={() =>
                void updatePref(
                  'supporter_badge_enabled',
                  prefs.supporter_badge_enabled === 'false' ? 'true' : 'false'
                )
              }
              onReplenishFreezes={(amt) => {
                const currentFreezes =
                  parseInt(prefs.supporter_vault_freezes || '0', 10) || 0;
                void updatePref(
                  'supporter_vault_freezes',
                  String(currentFreezes + amt)
                );
              }}
              onFreezeToday={() => {
                const todayStr = getEffectiveTodayDate(
                  parseInt(prefs.day_rollover_hour || '0', 10) || 0
                );
                void handleFreezeDate(todayStr).catch(() => {});
              }}
              onClose={() => setShowSupporterVault(false)}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <Suspense fallback={null}>
        <AnimatePresence>
          {showArchivedModal && (
            <ArchivedHabitsModal
              archivedTrackers={archivedTrackers}
              onRestore={(t) => void handleArchiveToggle(t).catch(() => {})}
              onDelete={(t) => handleDeleteTracker(t)}
              onClose={() => setShowArchivedModal(false)}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <Suspense fallback={null}>
        <AnimatePresence>
          {showVacationModal && (
            <VacationModeModal
              prefs={prefs}
              onSave={(enabled, start, end) =>
                updatePrefsBulk(
                  {
                    vacation_enabled: enabled ? 'true' : 'false',
                    vacation_start_date: start,
                    vacation_end_date: end,
                  },
                  'Unable to save Vacation Mode settings.',
                  true
                )
              }
              onClose={() => setShowVacationModal(false)}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <Suspense fallback={null}>
        <AnimatePresence>
          {showPastLogModal && (
            <PastLogModal
              trackers={trackers.filter((t) => !t.isArchived)}
              defaultTrackerId={selectedTracker?.id ?? ''}
              onSaveLog={(tid, ds, count, notes) => upsertEntry(tid, ds, count, notes)}
              onClose={() => setShowPastLogModal(false)}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <Suspense fallback={null}>
        <AnimatePresence>
          {(showFirstRunOnboarding || showOnboardingReview) && (
            <OnboardingModal
              isReviewMode={!showFirstRunOnboarding && showOnboardingReview}
              existingTrackerIds={trackers.map((t) => t.id)}
              onComplete={handleCompleteOnboarding}
              onOpenBackupImport={() => {
                setShowOnboardingReview(false);
                setShowBackupModal(true);
              }}
              onDismissReview={
                showOnboardingReview && !showFirstRunOnboarding
                  ? () => setShowOnboardingReview(false)
                  : undefined
              }
            />
          )}
        </AnimatePresence>
      </Suspense>
    </ThemeProvider>
  );
}
