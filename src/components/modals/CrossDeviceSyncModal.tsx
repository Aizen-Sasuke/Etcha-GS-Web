import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Cloud,
  CloudUpload,
  Copy,
  Download,
  GitMerge,
  Link2,
  LogOut,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  HabitEntry,
  ParsedBackupPreview,
  SyncConflict,
  SyncStatusSnapshot,
  Tracker,
} from '../../types/etcha';
import { useTheme } from '../../theme/ThemeProvider';
import { rgba } from '../../theme/contrast';
import { buildBackupPayload, parseBackupJson } from '../../db/database';
import { cloudSyncManager } from '../../services/cloudSync';
import { ensureCloudSyncLoaded } from '../../services/cloudSyncLoader';
import { MotionBackdrop, MotionDialogPanel } from '../MotionPrimitives';
import {
  CLOUD_BACKUP_FILENAME,
  deleteDriveBackup,
  downloadDriveBackup,
  DriveBackupFile,
  getAccessToken,
  googleSignIn,
  initDriveAuth,
  listDriveBackups,
  logoutGoogle,
  uploadDriveBackup,
} from '../../services/googleDriveSync';
import {
  decodeSyncInput,
  GeneratedSyncQrData,
  generateSyncQrCode,
} from '../../utils/syncLink';
import { useDialogFocus } from '../../utils/a11y';

interface CrossDeviceSyncModalProps {
  initialPreview?: ParsedBackupPreview | null;
  syncStatus: SyncStatusSnapshot;
  onSyncNow: () => Promise<SyncStatusSnapshot>;
  onResolveConflict: (
    conflictId: string,
    choice: 'local' | 'remote' | 'merge'
  ) => Promise<void>;
  onConfirmAccountSwitch: () => Promise<void>;
  onCancelAccountSwitch: () => Promise<void>;
  onApplyImport: (
    preview: ParsedBackupPreview,
    mode: 'merge' | 'replace'
  ) => Promise<void>;
  onClose: () => void;
}

type SyncTab = 'drive' | 'qr';

type PendingDriveConfirm =
  | { type: 'overwrite'; file: DriveBackupFile }
  | { type: 'delete'; file: DriveBackupFile }
  | null;

export const CrossDeviceSyncModal: React.FC<CrossDeviceSyncModalProps> = ({
  initialPreview = null,
  syncStatus,
  onSyncNow,
  onResolveConflict,
  onConfirmAccountSwitch,
  onCancelAccountSwitch,
  onApplyImport,
  onClose,
}) => {
  const { theme, onPrimary, accentSafe } = useTheme();
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, true);
  const [tab, setTab] = useState<SyncTab>(initialPreview ? 'qr' : 'drive');

  // Shared import preview state
  const [importPreview, setImportPreview] = useState<ParsedBackupPreview | null>(
    initialPreview
  );
  const [confirmReplaceImport, setConfirmReplaceImport] = useState(false);
  const [isApplyingImport, setIsApplyingImport] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Cloud conflicts state
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [resolvingConflictId, setResolvingConflictId] = useState<string | null>(
    null
  );
  const [isAccountActionBusy, setIsAccountActionBusy] = useState(false);

  // Google Drive state
  const [needsAuth, setNeedsAuth] = useState<boolean>(() => !getAccessToken());
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => getAccessToken());
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isDriveBusy, setIsDriveBusy] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveBackupFile[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<PendingDriveConfirm>(null);

  // QR & Sync Link state
  const [syncData, setSyncData] = useState<GeneratedSyncQrData | null>(null);
  const [isGeneratingQr, setIsGeneratingQr] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copiedWhich, setCopiedWhich] = useState<'url' | 'code' | null>(null);
  const [pasteInput, setPasteInput] = useState('');
  const isMountedRef = useRef(true);
  const inFlightQrRef = useRef(false);
  const qrGenIdRef = useRef(0);
  const hasAttemptedQrRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    void ensureCloudSyncLoaded().catch(() => {});
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadConflicts = useCallback(async () => {
    try {
      const list = await cloudSyncManager.listConflicts();
      setConflicts(list);
    } catch {
      // ignore read errors
    }
  }, []);

  useEffect(() => {
    void loadConflicts();
  }, [loadConflicts, syncStatus.conflictCount, syncStatus.state]);

  const refreshDriveFiles = useCallback(async (accessToken: string) => {
    setIsDriveBusy(true);
    setErrorMessage(null);
    try {
      const files = await listDriveBackups(accessToken);
      setDriveFiles(files);
      return files;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to list Google Drive backups.';
      if (msg.includes('(401)')) {
        setToken(null);
        setNeedsAuth(true);
      }
      setErrorMessage(msg);
      return null;
    } finally {
      setIsDriveBusy(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = initDriveAuth(
      (authUser, accessToken) => {
        setUser(authUser);
        setToken(accessToken);
        setNeedsAuth(false);
        void refreshDriveFiles(accessToken);
      },
      (authUser) => {
        setUser(authUser);
        setToken(null);
        setNeedsAuth(true);
      }
    );
    return unsubscribe;
  }, [refreshDriveFiles]);

  // Generate QR & compressed sync link when switching to QR tab
  const generateSyncCode = useCallback(async (force = false) => {
    if (inFlightQrRef.current && !force) return;
    inFlightQrRef.current = true;
    hasAttemptedQrRef.current = true;
    const reqId = ++qrGenIdRef.current;

    setIsGeneratingQr(true);
    setQrError(null);

    try {
      const payload = await buildBackupPayload();
      const result = await generateSyncQrCode(payload);
      if (!isMountedRef.current || reqId !== qrGenIdRef.current) return;
      setSyncData(result);
    } catch (err) {
      if (!isMountedRef.current || reqId !== qrGenIdRef.current) return;
      setQrError(
        err instanceof Error ? err.message : 'Could not generate QR code or sync link.'
      );
    } finally {
      if (reqId === qrGenIdRef.current) {
        inFlightQrRef.current = false;
        if (isMountedRef.current) {
          setIsGeneratingQr(false);
        }
      }
    }
  }, []);

  useEffect(() => {
    if (tab === 'qr' && !syncData && !hasAttemptedQrRef.current) {
      void generateSyncCode();
    }
  }, [tab, syncData, generateSyncCode]);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setErrorMessage(null);
    try {
      const res = await googleSignIn();
      setUser(res.user);
      setToken(res.accessToken);
      setNeedsAuth(false);
      await refreshDriveFiles(res.accessToken);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (msg.includes('unauthorized-domain')) {
        setErrorMessage(
          'This domain is not yet allowlisted in Firebase Auth Authorized Domains. You can add it in Firebase Console or use the Instant QR & Sync Link tab right next to this.'
        );
      } else if (!msg.includes('popup-closed-by-user')) {
        setErrorMessage(msg);
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    setErrorMessage(null);
    await logoutGoogle();
    setUser(null);
    setToken(null);
    setDriveFiles([]);
    setNeedsAuth(true);
    setStatusMessage('Signed out of Google account.');
  };

  const executeDriveUpload = async (
    existingFileId?: string,
    customFileName?: string
  ) => {
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setIsDriveBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const payload = await buildBackupPayload();
      const uploaded = await uploadDriveBackup(token, payload, existingFileId, {
        fileName: customFileName,
      });
      setStatusMessage(
        existingFileId
          ? `Updated ${uploaded.name} in Google Drive.`
          : `Saved ${uploaded.name} to Google Drive.`
      );
      setPendingConfirm(null);
      await refreshDriveFiles(token);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload to Google Drive failed.';
      if (msg.includes('(401)')) {
        setToken(null);
        setNeedsAuth(true);
      }
      setErrorMessage(msg);
    } finally {
      setIsDriveBusy(false);
    }
  };

  const handleSyncToDriveClick = async () => {
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    // Refresh list first so we never rely on stale driveFiles when checking for overwrites
    const latestFiles = (await refreshDriveFiles(token)) ?? driveFiles;
    const existing = latestFiles.find((f) => f.name === CLOUD_BACKUP_FILENAME);
    if (existing) {
      setPendingConfirm({ type: 'overwrite', file: existing });
    } else {
      await executeDriveUpload();
    }
  };

  const handleSaveDriveSnapshot = async () => {
    const stamp = new Date()
      .toISOString()
      .replace(/[:.]/g, '-')
      .slice(0, 19);
    await executeDriveUpload(undefined, `etcha-snapshot-${stamp}.json`);
  };

  const handlePullDriveFile = async (file: DriveBackupFile) => {
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setIsDriveBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    setConfirmReplaceImport(false);
    try {
      const jsonText = await downloadDriveBackup(token, file.id);
      const preview = parseBackupJson(jsonText);
      setImportPreview(preview);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to download Drive backup.';
      if (msg.includes('(401)')) {
        setToken(null);
        setNeedsAuth(true);
      }
      setImportPreview(null);
      setErrorMessage(msg);
    } finally {
      setIsDriveBusy(false);
    }
  };

  const executeDriveDelete = async (file: DriveBackupFile) => {
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setIsDriveBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await deleteDriveBackup(token, file.id);
      setStatusMessage(`Deleted "${file.name}" from Google Drive.`);
      setPendingConfirm(null);
      await refreshDriveFiles(token);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete Drive backup.';
      if (msg.includes('(401)')) {
        setToken(null);
        setNeedsAuth(true);
      }
      setErrorMessage(msg);
    } finally {
      setIsDriveBusy(false);
    }
  };

  const handleConfirmImport = async (mode: 'merge' | 'replace') => {
    if (!importPreview || isApplyingImport) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsApplyingImport(true);
    try {
      await onApplyImport(importPreview, mode);
      setStatusMessage(
        mode === 'replace'
          ? `Restored ${importPreview.trackerCount} habits & ${importPreview.entryCount} logs (safety snapshot created first).`
          : `Merged ${importPreview.trackerCount} habits & ${importPreview.entryCount} logs cleanly.`
      );
      setImportPreview(null);
      setConfirmReplaceImport(false);
      setSyncData(null);
      setQrError(null);
      hasAttemptedQrRef.current = false;
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to apply backup restore.'
      );
    } finally {
      setIsApplyingImport(false);
    }
  };

  const handleManualSyncNow = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    const next = await onSyncNow();
    if (next.state === 'synced') {
      setStatusMessage('Cloud sync complete. All changes are up to date.');
    } else if (next.state === 'offline_queued') {
      setStatusMessage(
        `Offline: ${next.pendingCount} change(s) queued and will sync automatically when online.`
      );
    } else if (next.state === 'conflict') {
      setErrorMessage(
        `${next.conflictCount} sync conflict(s) require your choice below.`
      );
    } else if (next.state === 'error' && next.lastError) {
      setErrorMessage(next.lastError);
    }
  };

  const handleResolveOneConflict = async (
    conflictId: string,
    choice: 'local' | 'remote' | 'merge'
  ) => {
    setResolvingConflictId(conflictId);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onResolveConflict(conflictId, choice);
      await loadConflicts();
      setStatusMessage('Conflict resolved and queued for cloud sync.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to resolve conflict.'
      );
    } finally {
      setResolvingConflictId(null);
    }
  };

  const handleCopy = async (value: string, which: 'url' | 'code') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedWhich(which);
      window.setTimeout(() => setCopiedWhich(null), 2000);
    } catch {
      setErrorMessage('Clipboard access blocked. Select and copy manually.');
    }
  };

  const handleDecodePaste = async () => {
    setErrorMessage(null);
    setConfirmReplaceImport(false);
    try {
      const jsonText = await decodeSyncInput(pasteInput);
      const parsed = parseBackupJson(jsonText);
      setImportPreview(parsed);
      setPasteInput('');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to read sync link or code.'
      );
    }
  };

  const formatBytes = (sizeStr?: string) => {
    const n = Number(sizeStr);
    if (!Number.isFinite(n) || n <= 0) return '';
    if (n < 1024) return `${n} B`;
    return `${(n / 1024).toFixed(1)} KB`;
  };

  const renderConflictDataSummary = (conflict: SyncConflict, side: 'local' | 'remote') => {
    const deleted = side === 'local' ? conflict.localDeleted : conflict.remoteDeleted;
    if (deleted) {
      return <span className="text-red-500 font-semibold">Deleted</span>;
    }
    if (conflict.entityType === 'tracker') {
      const t = (side === 'local' ? conflict.localData : conflict.remoteData) as Tracker | null;
      if (!t) return <span>Unavailable</span>;
      return (
        <span>
          {t.icon} {t.title} · {t.frequencyType} · target {t.targetCount}/day
          {t.isArchived ? ' · archived' : ''}
        </span>
      );
    }
    const e = (side === 'local' ? conflict.localData : conflict.remoteData) as HabitEntry | null;
    if (!e) return <span>Unavailable</span>;
    return (
      <span>
        Count: {e.count}
        {e.notes ? ` · Note: "${e.notes.slice(0, 60)}${e.notes.length > 60 ? '...' : ''}"` : ''}
      </span>
    );
  };

  const cloudStatusLabel =
    syncStatus.state === 'signed_out'
      ? 'Not signed in'
      : syncStatus.state === 'account_mismatch'
      ? 'Account switch confirmation needed'
      : syncStatus.state === 'conflict'
      ? `${syncStatus.conflictCount} conflict(s) to resolve`
      : syncStatus.state === 'syncing'
      ? 'Syncing with cloud...'
      : syncStatus.state === 'offline_queued'
      ? `Offline (${syncStatus.pendingCount} pending)`
      : syncStatus.state === 'error'
      ? 'Sync error (changes kept locally)'
      : syncStatus.pendingCount > 0
      ? `${syncStatus.pendingCount} change(s) pending`
      : 'All devices synced';

  return (
    <MotionBackdrop
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 backdrop-blur-sm"
      onClick={onClose}
    >
      <MotionDialogPanel
        panelRef={dialogRef}
        ariaLabelledBy="cross-device-sync-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl glass-modal"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <div>
            <h2
              id="cross-device-sync-title"
              className="text-lg font-bold"
              style={{ color: theme.textPrimary }}
            >
              Cross-Device Sync &amp; Cloud
            </h2>
            <p className="text-xs" style={{ color: theme.textSecondary }}>
              Automatic Firestore sync, Google Drive backups, and instant QR / link transfer
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-10 w-10 items-center justify-center rounded-xl glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Live Cloud Sync Status Banner */}
          <div className="rounded-2xl p-4 glass-elevated space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {!syncStatus.isOnline ? (
                    <WifiOff className="h-4 w-4 text-amber-500 shrink-0" />
                  ) : (
                    <Cloud className="h-4 w-4 shrink-0" style={{ color: accentSafe }} />
                  )}
                  <h3 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                    Cloud Sync Status: {cloudStatusLabel}
                  </h3>
                </div>
                <p className="text-xs mt-0.5 truncate" style={{ color: theme.textSecondary }}>
                  {syncStatus.uid
                    ? `Account: ${syncStatus.email || syncStatus.uid}${
                        syncStatus.lastSyncedAt
                          ? ` · Last synced ${new Date(syncStatus.lastSyncedAt).toLocaleString()}`
                          : ''
                      }`
                    : 'Sign in below to enable automatic cross-device cloud sync'}
                </p>
              </div>

              {syncStatus.uid && syncStatus.state !== 'account_mismatch' && (
                <button
                  onClick={() => void handleManualSyncNow()}
                  disabled={syncStatus.state === 'syncing' || !syncStatus.isOnline}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold disabled:opacity-50"
                  style={{ backgroundColor: theme.primary, color: onPrimary }}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      syncStatus.state === 'syncing' ? 'animate-spin' : ''
                    }`}
                  />
                  <span>
                    {syncStatus.state === 'syncing'
                      ? 'Syncing...'
                      : syncStatus.state === 'error'
                      ? 'Retry Sync'
                      : 'Sync Now'}
                  </span>
                </button>
              )}
            </div>

            {syncStatus.lastError && syncStatus.state === 'error' && (
              <div
                role="alert"
                className="rounded-xl bg-red-500/15 px-3 py-2 text-xs font-medium text-red-500"
              >
                {syncStatus.lastError}
              </div>
            )}

            {/* Account Switch Isolation Prompt */}
            {syncStatus.state === 'account_mismatch' && syncStatus.accountMismatch && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="h-5 w-5 shrink-0 text-amber-500 mt-0.5" />
                  <div className="space-y-1 text-xs">
                    <p className="font-bold" style={{ color: theme.textPrimary }}>
                      Preventing cross-account data mixing
                    </p>
                    <p style={{ color: theme.textSecondary }}>
                      This browser currently stores local habits from{' '}
                      <strong>
                        {syncStatus.accountMismatch.previousEmail ||
                          syncStatus.accountMismatch.previousUid}
                      </strong>
                      , and you signed in as{' '}
                      <strong>
                        {syncStatus.accountMismatch.incomingEmail ||
                          syncStatus.accountMismatch.incomingUid}
                      </strong>
                      . Cloud sync is paused until you choose how to proceed.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    onClick={async () => {
                      setIsAccountActionBusy(true);
                      try {
                        await onCancelAccountSwitch();
                        setStatusMessage('Signed out to keep your existing local data intact.');
                      } finally {
                        setIsAccountActionBusy(false);
                      }
                    }}
                    disabled={isAccountActionBusy}
                    className="min-h-[36px] rounded-xl px-3.5 py-1.5 text-xs font-semibold glass-subtle"
                    style={{ color: theme.textPrimary }}
                  >
                    Sign Out &amp; Keep Current Data
                  </button>
                  <button
                    onClick={async () => {
                      setIsAccountActionBusy(true);
                      setErrorMessage(null);
                      try {
                        await onConfirmAccountSwitch();
                        setStatusMessage(
                          'Saved local restore point for previous account and switched cleanly.'
                        );
                      } catch (err) {
                        setErrorMessage(
                          err instanceof Error ? err.message : 'Account switch failed.'
                        );
                      } finally {
                        setIsAccountActionBusy(false);
                      }
                    }}
                    disabled={isAccountActionBusy}
                    className="min-h-[36px] rounded-xl px-3.5 py-1.5 text-xs font-bold"
                    style={{ backgroundColor: theme.primary, color: onPrimary }}
                  >
                    {isAccountActionBusy
                      ? 'Switching...'
                      : 'Save Snapshot & Switch Account'}
                  </button>
                </div>
              </div>
            )}

            {/* Conflict Resolution List */}
            {conflicts.length > 0 && (
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-500">
                  <GitMerge className="h-4 w-4" />
                  <span>
                    {conflicts.length} Sync Conflict{conflicts.length === 1 ? '' : 's'} — Choose Version to Keep
                  </span>
                </div>
                {conflicts.map((conflict) => (
                  <div
                    key={conflict.id}
                    className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-2.5"
                  >
                    <div>
                      <p className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                        {conflict.title}
                      </p>
                      <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                        {conflict.reason}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                      <div className="rounded-lg p-2 glass-subtle">
                        <p className="font-semibold" style={{ color: accentSafe }}>
                          This Device
                        </p>
                        <p style={{ color: theme.textPrimary }}>
                          {renderConflictDataSummary(conflict, 'local')}
                        </p>
                      </div>
                      <div className="rounded-lg p-2 glass-subtle">
                        <p className="font-semibold" style={{ color: accentSafe }}>
                          Cloud Version
                        </p>
                        <p style={{ color: theme.textPrimary }}>
                          {renderConflictDataSummary(conflict, 'remote')}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => void handleResolveOneConflict(conflict.id, 'local')}
                        disabled={resolvingConflictId === conflict.id}
                        className="min-h-[34px] flex-1 rounded-xl px-3 py-1 text-xs font-bold"
                        style={{ backgroundColor: theme.primary, color: onPrimary }}
                      >
                        Keep This Device
                      </button>
                      <button
                        onClick={() => void handleResolveOneConflict(conflict.id, 'remote')}
                        disabled={resolvingConflictId === conflict.id}
                        className="min-h-[34px] flex-1 rounded-xl px-3 py-1 text-xs font-semibold glass-subtle"
                        style={{ color: theme.textPrimary }}
                      >
                        Keep Cloud
                      </button>
                      {!conflict.localDeleted && !conflict.remoteDeleted && (
                        <button
                          onClick={() => void handleResolveOneConflict(conflict.id, 'merge')}
                          disabled={resolvingConflictId === conflict.id}
                          className="min-h-[34px] flex-1 rounded-xl px-3 py-1 text-xs font-semibold glass-subtle"
                          style={{ color: accentSafe }}
                        >
                          Smart Merge
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Sub-tabs */}
          <div className="grid grid-cols-2 gap-1 rounded-2xl p-1 glass-subtle">
            <button
              onClick={() => setTab('drive')}
              className="flex min-h-[40px] items-center justify-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors"
              style={{
                backgroundColor: tab === 'drive' ? theme.primary : 'transparent',
                color: tab === 'drive' ? onPrimary : theme.textSecondary,
              }}
            >
              <Cloud className="h-4 w-4" />
              <span>Google Account &amp; Drive</span>
            </button>
            <button
              onClick={() => setTab('qr')}
              className="flex min-h-[40px] items-center justify-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors"
              style={{
                backgroundColor: tab === 'qr' ? theme.primary : 'transparent',
                color: tab === 'qr' ? onPrimary : theme.textSecondary,
              }}
            >
              <QrCode className="h-4 w-4" />
              <span>QR &amp; Sync Link</span>
            </button>
          </div>

          {statusMessage && (
            <div
              className="rounded-2xl px-4 py-2.5 text-xs font-semibold glass-elevated"
              style={{ color: accentSafe }}
            >
              {statusMessage}
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-2xl bg-red-500/15 px-4 py-3 text-xs font-semibold text-red-500"
            >
              {errorMessage}
            </div>
          )}

          {/* Mandatory Confirmation Dialog for Mutating Drive Operations */}
          {pendingConfirm && (
            <div
              className="rounded-2xl p-4 glass-elevated space-y-3 border"
              style={{ borderColor: theme.primary }}
            >
              <div className="flex items-start gap-3">
                <ShieldAlert className="h-5 w-5 shrink-0 text-amber-500 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                    {pendingConfirm.type === 'overwrite'
                      ? `Overwrite "${pendingConfirm.file.name}" on Google Drive?`
                      : `Delete "${pendingConfirm.file.name}" from Google Drive?`}
                  </h3>
                  <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                    {pendingConfirm.type === 'overwrite'
                      ? `This will replace your cloud backup last modified ${new Date(
                          pendingConfirm.file.modifiedTime
                        ).toLocaleString()} with this device's current data. Or use "Save Snapshot Copy" to keep the previous file too.`
                      : `This will permanently remove "${pendingConfirm.file.name}" from your Google Drive app backups.`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 justify-end">
                <button
                  onClick={() => setPendingConfirm(null)}
                  disabled={isDriveBusy}
                  className="min-h-[38px] rounded-xl px-4 py-1.5 text-xs font-semibold glass-subtle"
                  style={{ color: theme.textPrimary }}
                >
                  Cancel
                </button>
                {pendingConfirm.type === 'overwrite' && (
                  <button
                    onClick={() => void handleSaveDriveSnapshot()}
                    disabled={isDriveBusy}
                    className="min-h-[38px] rounded-xl px-4 py-1.5 text-xs font-semibold glass-subtle"
                    style={{ color: accentSafe }}
                  >
                    Save Snapshot Copy
                  </button>
                )}
                <button
                  onClick={() =>
                    pendingConfirm.type === 'overwrite'
                      ? void executeDriveUpload(pendingConfirm.file.id)
                      : void executeDriveDelete(pendingConfirm.file)
                  }
                  disabled={isDriveBusy}
                  className="min-h-[38px] rounded-xl px-4 py-1.5 text-xs font-bold"
                  style={{
                    backgroundColor:
                      pendingConfirm.type === 'delete' ? '#dc2626' : theme.primary,
                    color: '#ffffff',
                  }}
                >
                  {isDriveBusy
                    ? 'Working...'
                    : pendingConfirm.type === 'overwrite'
                    ? 'Confirm Overwrite'
                    : 'Confirm Delete'}
                </button>
              </div>
            </div>
          )}

          {/* Incoming Sync / Import Preview */}
          {importPreview && (
            <div className="rounded-2xl p-4 glass-elevated space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                  Confirm Incoming Sync
                </h3>
                <button
                  onClick={() => {
                    setImportPreview(null);
                    setConfirmReplaceImport(false);
                  }}
                  disabled={isApplyingImport}
                  className="text-xs font-semibold"
                  style={{ color: theme.textSecondary }}
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl p-2.5 glass-subtle">
                  <span style={{ color: theme.textSecondary }}>Source Device</span>
                  <p className="font-bold truncate" style={{ color: theme.textPrimary }}>
                    {importPreview.deviceName}
                  </p>
                  {importPreview.checksum && (
                    <p className="text-[11px] font-mono" style={{ color: theme.textSecondary }}>
                      Checksum: {importPreview.checksum}
                    </p>
                  )}
                </div>
                <div className="rounded-xl p-2.5 glass-subtle">
                  <span style={{ color: theme.textSecondary }}>Contents</span>
                  <p className="font-bold tabular-nums" style={{ color: theme.textPrimary }}>
                    {importPreview.trackerCount} habits · {importPreview.entryCount} logs
                  </p>
                </div>
              </div>
              {importPreview.entryCount === 0 && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  Note: This incoming backup contains 0 habit log entries (only settings/habits).
                </p>
              )}
              {importPreview.warnings && importPreview.warnings.length > 0 && (
                <div className="rounded-xl bg-amber-500/12 p-3 text-xs text-amber-600 dark:text-amber-400 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>Validation Notes</span>
                  </div>
                  {importPreview.warnings.map((w, i) => (
                    <p key={i}>• {w}</p>
                  ))}
                </div>
              )}

              {!confirmReplaceImport ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => void handleConfirmImport('merge')}
                    disabled={isApplyingImport}
                    className="min-h-[40px] flex-1 rounded-xl px-4 py-2 text-xs font-bold"
                    style={{ backgroundColor: theme.primary, color: onPrimary }}
                  >
                    {isApplyingImport ? 'Merging...' : 'Merge Into This Device'}
                  </button>
                  <button
                    onClick={() => setConfirmReplaceImport(true)}
                    disabled={isApplyingImport}
                    className="min-h-[40px] flex-1 rounded-xl px-4 py-2 text-xs font-bold glass-subtle text-red-500"
                  >
                    Replace All Local Data...
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 space-y-2.5">
                  <p className="text-xs leading-relaxed" style={{ color: theme.textPrimary }}>
                    Replacing will overwrite local habits and logs not present in this backup. An automatic safety restore point will be saved first.
                  </p>
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => setConfirmReplaceImport(false)}
                      disabled={isApplyingImport}
                      className="min-h-[36px] rounded-xl px-3.5 py-1.5 text-xs font-semibold glass-subtle"
                      style={{ color: theme.textPrimary }}
                    >
                      Back
                    </button>
                    <button
                      onClick={() => void handleConfirmImport('replace')}
                      disabled={isApplyingImport}
                      className="min-h-[36px] rounded-xl bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white"
                    >
                      {isApplyingImport ? 'Replacing...' : 'Confirm Replace All'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'drive' ? (
            <div className="space-y-4">
              {needsAuth || !token ? (
                <div className="rounded-2xl p-6 text-center glass-card space-y-4">
                  <div
                    className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl"
                    style={{
                      backgroundColor: rgba(theme.primary, 0.14),
                      color: accentSafe,
                    }}
                  >
                    <Cloud className="h-6 w-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-base font-bold" style={{ color: theme.textPrimary }}>
                      {user
                        ? `Connect Google Drive (${user.email})`
                        : 'Sign in with Google'}
                    </h3>
                    <p
                      className="mx-auto max-w-md text-xs leading-relaxed"
                      style={{ color: theme.textSecondary }}
                    >
                      Signing in with Google enables automatic Firestore cloud sync and
                      personal JSON backups in your private Google Drive (Etcha only accesses files it creates).
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    <button
                      onClick={() => void handleGoogleLogin()}
                      disabled={isLoggingIn}
                      className="gsi-material-button"
                    >
                      <div className="gsi-material-button-content-wrapper">
                        <div className="gsi-material-button-icon">
                          <svg
                            version="1.1"
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 48 48"
                            style={{ display: 'block' }}
                          >
                            <path
                              fill="#EA4335"
                              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                            />
                            <path
                              fill="#4285F4"
                              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                            />
                            <path
                              fill="#34A853"
                              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                            />
                            <path fill="none" d="M0 0h48v48H0z" />
                          </svg>
                        </div>
                        <span>
                          {isLoggingIn ? 'Connecting...' : 'Sign in with Google'}
                        </span>
                      </div>
                    </button>

                    {user && (
                      <button
                        onClick={() => void handleGoogleLogout()}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold glass-subtle text-red-500"
                      >
                        <LogOut className="h-4 w-4" />
                        <span>Sign Out</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {/* Connected Account + Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 glass-elevated">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold" style={{ color: accentSafe }}>
                        Connected to Google Drive
                      </p>
                      <p
                        className="truncate text-sm font-bold"
                        style={{ color: theme.textPrimary }}
                      >
                        {user?.displayName || user?.email || 'Google Account'}
                      </p>
                      {user?.email && user?.displayName && (
                        <p className="truncate text-xs" style={{ color: theme.textSecondary }}>
                          {user.email}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => void handleSyncToDriveClick()}
                        disabled={isDriveBusy}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold shadow-sm"
                        style={{ backgroundColor: theme.primary, color: onPrimary }}
                      >
                        <CloudUpload className="h-4 w-4" />
                        <span>{isDriveBusy ? 'Working...' : 'Save to Drive'}</span>
                      </button>

                      <button
                        onClick={() => void refreshDriveFiles(token)}
                        disabled={isDriveBusy}
                        title="Refresh Drive backups"
                        className="flex h-10 w-10 items-center justify-center rounded-xl glass-subtle"
                        style={{ color: theme.textPrimary }}
                      >
                        <RefreshCw className={`h-4 w-4 ${isDriveBusy ? 'animate-spin' : ''}`} />
                      </button>

                      <button
                        onClick={() => void handleGoogleLogout()}
                        title="Sign out"
                        className="flex h-10 w-10 items-center justify-center rounded-xl glass-subtle text-red-500"
                      >
                        <LogOut className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Cloud Backups List */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                        Backups in Google Drive
                      </h3>
                      <button
                        onClick={() => void handleSaveDriveSnapshot()}
                        disabled={isDriveBusy}
                        className="text-xs font-semibold"
                        style={{ color: accentSafe }}
                      >
                        + Save Timestamped Snapshot
                      </button>
                    </div>

                    {driveFiles.length === 0 ? (
                      <div className="rounded-2xl p-6 text-center glass-subtle">
                        <p className="text-xs" style={{ color: theme.textSecondary }}>
                          No Etcha Drive backups found yet. Click <strong>Save to Drive</strong> above
                          to upload your current habits and logs.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {driveFiles.map((file) => (
                          <div
                            key={file.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5 glass-card"
                          >
                            <div className="min-w-0">
                              <p
                                className="truncate text-sm font-semibold"
                                style={{ color: theme.textPrimary }}
                              >
                                {file.name}
                              </p>
                              <p className="text-xs tabular-nums" style={{ color: theme.textSecondary }}>
                                Updated {new Date(file.modifiedTime).toLocaleString()}
                                {file.size ? ` · ${formatBytes(file.size)}` : ''}
                              </p>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                onClick={() => void handlePullDriveFile(file)}
                                disabled={isDriveBusy}
                                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold glass-subtle"
                                style={{ color: accentSafe }}
                              >
                                <Download className="h-3.5 w-3.5" />
                                <span>Restore / Merge</span>
                              </button>

                              <button
                                onClick={() => setPendingConfirm({ type: 'delete', file })}
                                disabled={isDriveBusy}
                                aria-label={`Delete ${file.name}`}
                                className="flex h-9 w-9 items-center justify-center rounded-xl glass-subtle text-red-500"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : (
            /* Tab 2: Serverless QR Code & Compressed Sync Link */
            <div className="space-y-4">
              <div className="rounded-2xl p-4 glass-card space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                      Send From This Device
                    </h3>
                    <p className="text-xs" style={{ color: theme.textSecondary }}>
                      Works everywhere with no account needed (
                      {isGeneratingQr && !syncData
                        ? 'generating...'
                        : syncData?.summary || 'ready'}
                      )
                    </p>
                  </div>
                  <button
                    onClick={() => void generateSyncCode(true)}
                    disabled={isGeneratingQr}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-semibold glass-subtle disabled:opacity-60"
                    style={{ color: theme.textPrimary }}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${isGeneratingQr ? 'animate-spin' : ''}`}
                    />
                    <span>{isGeneratingQr ? 'Generating...' : 'Refresh'}</span>
                  </button>
                </div>

                {isGeneratingQr && !syncData && (
                  <div
                    role="status"
                    className="flex flex-col items-center justify-center gap-2 rounded-2xl p-6 text-center glass-subtle"
                  >
                    <RefreshCw
                      className="h-6 w-6 animate-spin"
                      style={{ color: theme.primary }}
                    />
                    <p className="text-xs font-medium" style={{ color: theme.textSecondary }}>
                      Preparing compressed sync link and QR code...
                    </p>
                  </div>
                )}

                {qrError && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-500"
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">QR &amp; sync link generation failed</p>
                        <p className="opacity-90 mt-0.5">{qrError}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => void generateSyncCode(true)}
                        disabled={isGeneratingQr}
                        className="rounded-xl px-3 py-1.5 font-semibold glass-subtle text-red-500 disabled:opacity-60"
                      >
                        Retry
                      </button>
                      <button
                        onClick={() => setTab('drive')}
                        className="rounded-xl px-3 py-1.5 font-semibold glass-subtle"
                        style={{ color: theme.textPrimary }}
                      >
                        Use Cloud / Drive
                      </button>
                    </div>
                  </div>
                )}

                {syncData && (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-center">
                    <div className="sm:col-span-5 flex flex-col items-center justify-center">
                      {syncData.qrDataUrl ? (
                        <div
                          className={`rounded-2xl bg-white p-3 shadow-sm transition-opacity ${
                            isGeneratingQr ? 'opacity-60' : 'opacity-100'
                          }`}
                        >
                          <img
                            src={syncData.qrDataUrl}
                            alt="Etcha cross-device sync QR code"
                            className="h-44 w-44"
                          />
                        </div>
                      ) : (
                        <div className="w-full rounded-2xl p-4 text-center glass-subtle space-y-2">
                          <QrCode
                            className="mx-auto h-8 w-8"
                            style={{ color: theme.textSecondary }}
                          />
                          <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                            {syncData.qrMessage ||
                              'History is too large for a single QR code—use Copy Sync Link, Copy Sync Code, or Google Drive instead.'}
                          </p>
                          <button
                            onClick={() => setTab('drive')}
                            className="inline-flex items-center justify-center rounded-xl px-3 py-1.5 text-xs font-semibold glass-card"
                            style={{ color: accentSafe }}
                          >
                            Switch to Cloud / Google Drive
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="sm:col-span-7 space-y-2.5">
                      <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                        {syncData.qrDataUrl
                          ? 'Scan this QR code with your phone camera, or copy the link/code and open it on your other device to merge or replace habits in one tap.'
                          : 'Your compressed sync link and code are ready below—copy and open the link on your other device, or use Cloud Sync / Google Drive.'}
                      </p>

                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => void handleCopy(syncData.url, 'url')}
                          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold"
                          style={{ backgroundColor: theme.primary, color: onPrimary }}
                        >
                          {copiedWhich === 'url' ? (
                            <Check className="h-4 w-4" />
                          ) : (
                            <Link2 className="h-4 w-4" />
                          )}
                          <span>
                            {copiedWhich === 'url' ? 'Link Copied' : 'Copy Sync Link'}
                          </span>
                        </button>

                        <button
                          onClick={() => void handleCopy(syncData.code, 'code')}
                          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold glass-subtle"
                          style={{ color: theme.textPrimary }}
                        >
                          {copiedWhich === 'code' ? (
                            <Check className="h-4 w-4" />
                          ) : (
                            <Copy className="h-4 w-4" />
                          )}
                          <span>
                            {copiedWhich === 'code' ? 'Code Copied' : 'Copy Sync Code'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Receive from another device */}
              <div className="rounded-2xl p-4 glass-card space-y-3">
                <div>
                  <h3 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                    Receive From Another Device
                  </h3>
                  <p className="text-xs" style={{ color: theme.textSecondary }}>
                    Paste an Etcha sync link or sync code from your phone or desktop
                  </p>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={pasteInput}
                    onChange={(e) => setPasteInput(e.target.value)}
                    placeholder="Paste #etcha-sync=... link or gz.... code"
                    className="min-h-[42px] flex-1 rounded-xl px-3.5 text-xs glass-subtle"
                    style={{ color: theme.textPrimary }}
                  />
                  <button
                    onClick={() => void handleDecodePaste()}
                    className="min-h-[42px] rounded-xl px-4 py-2 text-xs font-bold whitespace-nowrap"
                    style={{ backgroundColor: theme.primary, color: onPrimary }}
                  >
                    Load &amp; Preview
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </MotionDialogPanel>
    </MotionBackdrop>
  );
};
