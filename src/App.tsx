import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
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
  clearDemoData,
  createCheckInUndoCoordinator,
  createLocalSnapshot,
  db,
  deleteHabitEntry,
  deleteLocalSnapshot,
  deleteTrackerAndEntries,
  initializeDatabase,
  parseBackupJson,
  recordFocusCompletionEntry,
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
  cloudSyncManager,
  setCloudSyncDataAppliedListener,
} from './services/cloudSync';
import { testFirestoreConnection } from './services/firebaseClient';
import { ThemeProvider } from './theme/ThemeProvider';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { OpticalGlassFilters } from './components/OpticalGlassFilters';
import { CelebrationCanvas } from './components/CelebrationCanvas';
import { NavShell } from './components/NavShell';
import { HomeView } from './components/HomeView';
import { AnalyticsView } from './components/AnalyticsView';
import { HistoryView } from './components/HistoryView';
import { SettingsView } from './components/SettingsView';
import { ThemeStudioModal } from './components/modals/ThemeStudioModal';
import { TypographyStudioModal } from './components/modals/TypographyStudioModal';
import { HabitEditorModal } from './components/modals/HabitEditorModal';
import { DayDetailSheet } from './components/modals/DayDetailSheet';
import { DailyJournalModal } from './components/modals/DailyJournalModal';
import { FocusTimerSheet } from './components/modals/FocusTimerSheet';
import { BackupModal } from './components/modals/BackupModal';
import { CrossDeviceSyncModal } from './components/modals/CrossDeviceSyncModal';
import { SupporterVaultModal } from './components/modals/SupporterVaultModal';
import {
  ArchivedHabitsModal,
  PastLogModal,
  VacationModeModal,
} from './components/modals/UtilityModals';
import {
  getEffectiveTodayDate,
  pad2,
} from './utils/habits';
import { playFocusChime, triggerNotification } from './utils/celebrations';
import { decodeSyncInput, SYNC_HASH_PREFIX } from './utils/syncLink';

function defaultFocusSession(trackerId: string): FocusSessionState {
  return {
    trackerId,
    mode: 'pomodoro',
    phase: 'focus',
    isRunning: false,
    durationSeconds: 25 * 60,
    elapsedSeconds: 0,
    lastTickAt: Date.now(),
    completedCycles: 0,
  };
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [trackers, setTrackers] = useState<Tracker[]>([]);
  const [entries, setEntries] = useState<HabitEntry[]>([]);
  const [prefs, setPrefs] = useState<PreferencesMap>(DEFAULT_PREFERENCES);
  const [snapshots, setSnapshots] = useState<LocalSnapshot[]>([]);
  const [activeTab, setActiveTab] = useState<MainTab>('home');

  // Celebrations, Errors, Sync & Undo
  const [burstKey, setBurstKey] = useState(0);
  const [burstAccent, setBurstAccent] = useState<string | null>(null);
  const [dbError, setDbError] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot>(() =>
    cloudSyncManager.getSnapshot()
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

  // Focus Session State
  const [focusSession, setFocusSession] = useState<FocusSessionState>(() =>
    defaultFocusSession('sample_mindful')
  );

  const reportDbError = useCallback((err: unknown, fallback: string) => {
    const message = err instanceof Error && err.message ? err.message : fallback;
    setDbError(message);
  }, []);

  const reloadFromDb = useCallback(async () => {
    const data = await initializeDatabase();
    setTrackers(data.trackers);
    setEntries(data.entries);
    setPrefs(data.preferences);
    setSnapshots(data.snapshots);
    return data;
  }, []);

  useEffect(() => {
    void testFirestoreConnection();
    setCloudSyncDataAppliedListener(() => reloadFromDb());
    const unsubSync = cloudSyncManager.subscribe(setSyncStatus);

    void reloadFromDb()
      .then((data) => {
        if (data.preferences.active_focus_session_json) {
          try {
            const parsed = JSON.parse(
              data.preferences.active_focus_session_json
            ) as FocusSessionState;
            if (parsed && typeof parsed.elapsedSeconds === 'number') {
              let elapsed = parsed.elapsedSeconds;
              if (parsed.isRunning && parsed.lastTickAt) {
                const deltaSec = Math.max(
                  0,
                  Math.floor((Date.now() - parsed.lastTickAt) / 1000)
                );
                elapsed += deltaSec;
              }
              setFocusSession({
                ...parsed,
                elapsedSeconds: elapsed,
                lastTickAt: Date.now(),
              });
            }
          } catch {
            // ignore malformed saved session
          }
        }
        cloudSyncManager.start();
        setReady(true);
      })
      .catch((err) => {
        reportDbError(err, 'Unable to initialize local database.');
        cloudSyncManager.start();
        setReady(true);
      });

    return () => {
      unsubSync();
      setCloudSyncDataAppliedListener(null);
      cloudSyncManager.stop();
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

  // Preference helper
  const updatePref = useCallback(
    async <K extends keyof PreferencesMap>(key: K, value: PreferencesMap[K]) => {
      let prevValue: PreferencesMap[K] | undefined;
      setPrefs((prev) => {
        prevValue = prev[key];
        return { ...prev, [key]: value };
      });
      try {
        await setPreference(key, value);
        setDbError(null);
      } catch (err) {
        if (prevValue !== undefined) {
          const rollback = prevValue;
          setPrefs((prev) => ({ ...prev, [key]: rollback }));
        }
        reportDbError(err, 'Unable to save preference.');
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
    (accentColor?: string | null) => {
      if (prefs.celebrations_enabled === 'false') return;
      setBurstAccent(accentColor ?? null);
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
      }
    },
    [reportDbError]
  );

  // Quick check-in for today (reads persisted DB state atomically inside serialized tx)
  const handleQuickCheckIn = useCallback(
    async (tracker: Tracker, moodOverride?: string | null) => {
      const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
      const todayStr = getEffectiveTodayDate(rollover);

      try {
        const { entries: nextEntries, undoRecord } =
          await checkInCoordinatorRef.current.checkIn(
            tracker,
            todayStr,
            moodOverride
          );
        setEntries(nextEntries);
        setUndoState(undoRecord);
        setDbError(null);
        if (tracker.type !== 'bad') {
          triggerCelebration(tracker.accentColor);
        }
      } catch (err) {
        reportDbError(err, 'Unable to record check-in.');
      }
    },
    [prefs.day_rollover_hour, reportDbError, triggerCelebration]
  );

  const handleUndoLastCheckIn = useCallback(async () => {
    try {
      const result = await checkInCoordinatorRef.current.undo();
      if (!result) return;
      setEntries(result.entries);
      setUndoState(checkInCoordinatorRef.current.getUndo());
      setDbError(null);
    } catch (err) {
      setUndoState(checkInCoordinatorRef.current.getUndo());
      reportDbError(err, 'Unable to undo last check-in.');
    }
  }, [reportDbError]);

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

  // Focus Timer persistence & background tick
  const updateFocusSession = useCallback(
    (next: FocusSessionState) => {
      setFocusSession(next);
      void setPreference('active_focus_session_json', JSON.stringify(next)).catch(
        (err) => reportDbError(err, 'Unable to persist focus timer state.')
      );
    },
    [reportDbError]
  );

  const handleCompleteFocusSession = useCallback(
    async (trackerId: string, minutes: number) => {
      const target = trackers.find((t) => t.id === trackerId);
      if (!target) return;
      const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
      const todayStr = getEffectiveTodayDate(rollover);
      try {
        checkInCoordinatorRef.current.invalidateForEntry(target.id, todayStr);
        setUndoState(checkInCoordinatorRef.current.getUndo());
        const { entries: nextEntries } = await recordFocusCompletionEntry(
          target.id,
          todayStr,
          minutes
        );
        setEntries(nextEntries);
        setDbError(null);
        triggerCelebration(target.accentColor);
      } catch (err) {
        reportDbError(err, 'Unable to log completed focus session.');
      }
    },
    [prefs.day_rollover_hour, reportDbError, trackers, triggerCelebration]
  );

  // Keep latest callback ref for interval
  const focusCompleteRef = useRef(handleCompleteFocusSession);
  focusCompleteRef.current = handleCompleteFocusSession;

  useEffect(() => {
    if (!focusSession.isRunning) return;
    const timer = window.setInterval(() => {
      setFocusSession((prev) => {
        if (!prev.isRunning) return prev;
        const nextElapsed = prev.elapsedSeconds + 1;

        if (
          prev.mode !== 'stopwatch' &&
          prev.durationSeconds > 0 &&
          nextElapsed >= prev.durationSeconds
        ) {
          playFocusChime();
          if (prev.mode === 'pomodoro' && prev.phase === 'focus') {
            triggerNotification(
              'Focus Phase Complete!',
              'Logged your habit. Starting a 5-minute break.'
            );
            void focusCompleteRef.current(
              prev.trackerId,
              Math.round(prev.durationSeconds / 60)
            );
            const nextState: FocusSessionState = {
              ...prev,
              phase: 'break',
              isRunning: true,
              durationSeconds: 5 * 60,
              elapsedSeconds: 0,
              completedCycles: prev.completedCycles + 1,
              lastTickAt: Date.now(),
            };
            void setPreference('active_focus_session_json', JSON.stringify(nextState));
            return nextState;
          }

          if (prev.mode === 'pomodoro' && prev.phase === 'break') {
            triggerNotification('Break Complete!', 'Ready for your next focus cycle.');
            const nextState: FocusSessionState = {
              ...prev,
              phase: 'focus',
              isRunning: false,
              durationSeconds: 25 * 60,
              elapsedSeconds: 0,
              lastTickAt: Date.now(),
            };
            void setPreference('active_focus_session_json', JSON.stringify(nextState));
            return nextState;
          }

          // Countdown finished
          triggerNotification('Focus Countdown Complete!', 'Habit check-in logged.');
          void focusCompleteRef.current(
            prev.trackerId,
            Math.round(prev.durationSeconds / 60)
          );
          const finished: FocusSessionState = {
            ...prev,
            isRunning: false,
            elapsedSeconds: 0,
            completedCycles: prev.completedCycles + 1,
            lastTickAt: Date.now(),
          };
          void setPreference('active_focus_session_json', JSON.stringify(finished));
          return finished;
        }

        const updated: FocusSessionState = {
          ...prev,
          elapsedSeconds: nextElapsed,
          lastTickAt: Date.now(),
        };
        if (nextElapsed % 5 === 0) {
          void setPreference('active_focus_session_json', JSON.stringify(updated));
        }
        return updated;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [focusSession.isRunning]);

  // Browser Reminder Scheduler (checks every 30s)
  const lastNotifiedMinute = useRef<string>('');
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = new Date();
      const hhmm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
      if (lastNotifiedMinute.current === hhmm) return;

      const todayStr = getEffectiveTodayDate(
        parseInt(prefs.day_rollover_hour || '0', 10) || 0
      );

      if (prefs.reminders_enabled === 'true' && (prefs.reminder_time || '21:00') === hhmm) {
        lastNotifiedMinute.current = hhmm;
        triggerNotification('Etcha Daily Check-In', 'Time to review and log your daily habits.');
        return;
      }

      for (const t of trackers) {
        if (!t.isArchived && t.reminderEnabled && t.reminderTime === hhmm) {
          const doneToday = entries.some(
            (e) =>
              e.trackerId === t.id &&
              e.dateString === todayStr &&
              e.count >= t.targetCount
          );
          if (!doneToday) {
            lastNotifiedMinute.current = hhmm;
            triggerNotification(`${t.icon} ${t.title}`, 'Scheduled habit reminder.');
            break;
          }
        }
      }
    }, 30000);
    return () => clearInterval(id);
  }, [entries, prefs.day_rollover_hour, prefs.reminder_time, prefs.reminders_enabled, trackers]);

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

  const handleReorderTracker = async (id: string, dir: -1 | 1) => {
    try {
      const active = trackers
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
  };

  const handleFreezeDate = async (dateString: string) => {
    const currentVault = parseInt(prefs.supporter_vault_freezes || '0', 10) || 0;
    if (currentVault <= 0) return;
    const historySet = new Set(
      (prefs.streak_freeze_history || '')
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
    const prevSnapshot = {
      streak_freeze_date: prefs.streak_freeze_date,
      streak_freeze_history: prefs.streak_freeze_history,
      supporter_vault_freezes: prefs.supporter_vault_freezes,
    };
    setPrefs((p) => ({ ...p, ...updates }));
    try {
      await setPreferencesBulk(updates);
      setDbError(null);
    } catch (err) {
      setPrefs((p) => ({ ...p, ...prevSnapshot }));
      reportDbError(err, 'Unable to apply streak freeze.');
    }
  };

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#EBE4D3] text-[#131311]">
        <div className="text-sm font-semibold">Loading Etcha...</div>
      </div>
    );
  }

  return (
    <ThemeProvider
      themeId={prefs.selected_theme}
      customPrimary={prefs.custom_primary_color}
      customBackground={prefs.custom_background_color}
      fontKey={(prefs.selected_font || 'space_grotesk') as FontKey}
      glassRenderMode={(prefs.glass_render_mode || 'auto') as GlassRenderMode}
      refreshRate={(prefs.animation_refresh_rate || '120') as AnimationRefreshRate}
    >
      <OpticalGlassFilters />
      <AmbientBackdrop
        ambientMotionEnabled={prefs.ambient_motion_enabled === 'true'}
        paused={showThemeStudio}
      />
      <CelebrationCanvas burstKey={burstKey} accentHex={burstAccent} />

      <NavShell
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onNewHabit={() => setHabitEditorTarget(null)}
        onOpenFocusTimer={() => {
          if (!focusSession.isRunning && selectedTracker) {
            setFocusSession((prev) => ({
              ...prev,
              trackerId: selectedTracker.id,
              durationSeconds:
                prev.mode === 'countdown'
                  ? selectedTracker.defaultFocusMinutes * 60
                  : prev.durationSeconds,
            }));
          }
          setShowFocusTimer(true);
        }}
        onOpenSync={() => setShowSyncModal(true)}
        focusActive={focusSession.isRunning}
        isSupporter={prefs.is_supporter === 'true'}
        supporterBadgeEnabled={prefs.supporter_badge_enabled !== 'false'}
        syncStatus={syncStatus}
      >
        {dbError && (
          <div
            role="alert"
            className="mx-auto mb-4 flex max-w-6xl items-center justify-between gap-3 rounded-2xl border border-red-500/40 bg-red-500/15 px-4 py-3 text-xs font-semibold text-red-500"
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
            onSelectTracker={(id) => void updatePref('selected_tracker_id', id)}
            onReorderTracker={(id, dir) => void handleReorderTracker(id, dir)}
            onQuickCheckIn={(t, mood) => void handleQuickCheckIn(t, mood)}
            onOpenDayDetail={(t, ds) =>
              setDayDetailTarget({ tracker: t, dateString: ds })
            }
            onOpenHabitEditor={(t) => setHabitEditorTarget(t ?? null)}
            onOpenArchived={() => setShowArchivedModal(true)}
            onOpenJournal={(ds) => setJournalDateTarget(ds)}
            onOpenFocusTimer={() => setShowFocusTimer(true)}
            onOpenSupporterVault={() => setShowSupporterVault(true)}
            onToggleSupporterBadge={() =>
              void updatePref(
                'supporter_badge_enabled',
                prefs.supporter_badge_enabled === 'false' ? 'true' : 'false'
              )
            }
            onClearDemo={() => {
              void clearDemoData()
                .then(() => reloadFromDb())
                .catch((err) => reportDbError(err, 'Unable to clear demo habit.'));
            }}
            onDismissDemoBanner={() =>
              void updatePref('demo_banner_dismissed', 'true')
            }
            onSelectMoodToday={(emoji) => void handleSelectMoodToday(emoji)}
            undoBanner={
              undoState
                ? {
                    trackerTitle: undoState.trackerTitle,
                    dateString: undoState.dateString,
                  }
                : null
            }
            onUndoLastCheckIn={() => void handleUndoLastCheckIn()}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsView
            trackers={trackers}
            entries={entries}
            prefs={prefs}
            selectedTrackerId={selectedTracker?.id ?? ''}
            onSelectTracker={(id) => void updatePref('selected_tracker_id', id)}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            trackers={trackers}
            entries={entries}
            prefs={prefs}
            onEditEntry={(t, ds) =>
              setDayDetailTarget({ tracker: t, dateString: ds })
            }
            onDeleteEntry={async (entry) => {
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
            }}
            onOpenAddPastLog={() => setShowPastLogModal(true)}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            prefs={prefs}
            archivedCount={archivedTrackers.length}
            hasDemoHabit={trackers.some((t) => t.id === 'sample_mindful')}
            syncStatus={syncStatus}
            onUpdatePref={(k, v) => void updatePref(k, v)}
            onOpenThemeStudio={() => setShowThemeStudio(true)}
            onOpenTypographyStudio={() => setShowTypographyStudio(true)}
            onOpenVacationModal={() => setShowVacationModal(true)}
            onOpenArchivedModal={() => setShowArchivedModal(true)}
            onOpenBackupModal={() => setShowBackupModal(true)}
            onOpenSyncModal={() => setShowSyncModal(true)}
            onOpenSupporterModal={() => setShowSupporterVault(true)}
            onReloadDemo={() => {
              void reloadDemoHabit()
                .then(() => reloadFromDb())
                .catch((err) => reportDbError(err, 'Unable to reload demo habit.'));
            }}
            onClearDemo={() => {
              void clearDemoData()
                .then(() => reloadFromDb())
                .catch((err) => reportDbError(err, 'Unable to clear demo habit.'));
            }}
            onRequestNotificationPermission={async () => {
              if ('Notification' in window && Notification.permission === 'default') {
                await Notification.requestPermission();
              }
            }}
          />
        )}
      </NavShell>

      {/* Modals & Sheets */}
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
              const updates = {
                custom_primary_color: primary,
                custom_background_color: bg,
                selected_theme: 'custom',
              };
              setPrefs((p) => ({ ...p, ...updates }));
              void setPreferencesBulk(updates);
            }}
            onOpenSupporterVault={() => {
              setShowThemeStudio(false);
              setShowSupporterVault(true);
            }}
            onClose={() => setShowThemeStudio(false)}
          />
        )}
      </AnimatePresence>

      {showTypographyStudio && (
        <TypographyStudioModal
          selectedFont={(prefs.selected_font || 'space_grotesk') as FontKey}
          onSelectFont={(f) => void updatePref('selected_font', f)}
          onClose={() => setShowTypographyStudio(false)}
        />
      )}

      {habitEditorTarget !== undefined && (
        <HabitEditorModal
          tracker={habitEditorTarget}
          todayStr={getEffectiveTodayDate(
            parseInt(prefs.day_rollover_hour || '0', 10) || 0
          )}
          onSave={(saved) => void handleSaveTracker(saved)}
          onArchiveToggle={
            habitEditorTarget ? (t) => void handleArchiveToggle(t) : undefined
          }
          onDelete={
            habitEditorTarget ? (t) => void handleDeleteTracker(t) : undefined
          }
          onClose={() => setHabitEditorTarget(undefined)}
        />
      )}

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
            void upsertEntry(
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
          onFreezeDate={(ds) => void handleFreezeDate(ds)}
          onOpenHabitSettings={() => {
            const t = dayDetailTarget.tracker;
            setDayDetailTarget(null);
            setHabitEditorTarget(t);
          }}
          onClose={() => setDayDetailTarget(null)}
        />
      )}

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
            }
          }}
          onClose={() => setJournalDateTarget(null)}
        />
      )}

      {showFocusTimer && (
        <FocusTimerSheet
          trackers={trackers}
          activeTracker={selectedTracker}
          session={focusSession}
          onUpdateSession={updateFocusSession}
          onCompleteSession={(tid, mins) =>
            void handleCompleteFocusSession(tid, mins)
          }
          onClose={() => setShowFocusTimer(false)}
        />
      )}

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

      {showSyncModal && (
        <CrossDeviceSyncModal
          initialPreview={incomingSyncPreview}
          syncStatus={syncStatus}
          onSyncNow={() => cloudSyncManager.syncNow({ force: true })}
          onResolveConflict={(id, choice) =>
            cloudSyncManager.resolveConflict(id, choice)
          }
          onConfirmAccountSwitch={() => cloudSyncManager.confirmAccountSwitch()}
          onCancelAccountSwitch={() => cloudSyncManager.cancelAccountSwitch()}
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

      {showSupporterVault && (
        <SupporterVaultModal
          prefs={prefs}
          onActivateSupporter={(tier) => {
            const bonus = tier === 'champion' ? 12 : tier === 'builder' ? 6 : 3;
            const currentFreezes =
              parseInt(prefs.supporter_vault_freezes || '0', 10) || 0;
            const updates: Partial<PreferencesMap> = {
              is_supporter: 'true',
              supporter_tier: tier,
              supporter_badge_enabled: 'true',
              supporter_vault_freezes: String(Math.max(currentFreezes, bonus)),
            };
            setPrefs((p) => ({ ...p, ...updates }));
            void setPreferencesBulk(updates);
            triggerCelebration(null);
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
            void handleFreezeDate(todayStr);
          }}
          onClose={() => setShowSupporterVault(false)}
        />
      )}

      {showArchivedModal && (
        <ArchivedHabitsModal
          archivedTrackers={archivedTrackers}
          onRestore={(t) => void handleArchiveToggle(t)}
          onDelete={(t) => handleDeleteTracker(t)}
          onClose={() => setShowArchivedModal(false)}
        />
      )}

      {showVacationModal && (
        <VacationModeModal
          prefs={prefs}
          onSave={(enabled, start, end) => {
            const updates: Partial<PreferencesMap> = {
              vacation_enabled: enabled ? 'true' : 'false',
              vacation_start_date: start,
              vacation_end_date: end,
            };
            setPrefs((p) => ({ ...p, ...updates }));
            void setPreferencesBulk(updates);
          }}
          onClose={() => setShowVacationModal(false)}
        />
      )}

      {showPastLogModal && (
        <PastLogModal
          trackers={trackers.filter((t) => !t.isArchived)}
          defaultTrackerId={selectedTracker?.id ?? ''}
          onSaveLog={(tid, ds, count, notes) =>
            void upsertEntry(tid, ds, count, notes)
          }
          onClose={() => setShowPastLogModal(false)}
        />
      )}
    </ThemeProvider>
  );
}
