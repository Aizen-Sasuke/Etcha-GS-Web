import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  Download,
  FileSpreadsheet,
  History,
  Plus,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  HabitEntry,
  LocalSnapshot,
  ParsedBackupPreview,
  Tracker,
} from '../../types/etcha';
import { useTheme } from '../../theme/ThemeProvider';
import { rgba } from '../../theme/contrast';
import {
  buildBackupPayload,
  buildCsvExport,
  parseBackupJson,
} from '../../db/database';
import { useDialogFocus } from '../../utils/a11y';
import { MotionBackdrop, MotionDialogPanel } from '../MotionPrimitives';

interface BackupModalProps {
  trackers: Tracker[];
  entries: HabitEntry[];
  selectedTrackerId: string;
  snapshots: LocalSnapshot[];
  onCreateSnapshot: (name: string) => Promise<void>;
  onRestoreSnapshot: (snap: LocalSnapshot) => Promise<void>;
  onDeleteSnapshot: (id: number) => Promise<void>;
  onApplyImport: (
    preview: ParsedBackupPreview,
    mode: 'merge' | 'replace'
  ) => Promise<void>;
  onOpenSyncModal: () => void;
  onClose: () => void;
}

export const BackupModal: React.FC<BackupModalProps> = ({
  trackers,
  entries,
  selectedTrackerId,
  snapshots,
  onCreateSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onApplyImport,
  onOpenSyncModal,
  onClose,
}) => {
  const { theme, onPrimary, accentSafe } = useTheme();
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  useDialogFocus(dialogRef, true);
  const [snapshotName, setSnapshotName] = useState('');
  const [importPreview, setImportPreview] = useState<ParsedBackupPreview | null>(
    null
  );
  const [confirmReplaceImport, setConfirmReplaceImport] = useState(false);
  const [confirmRestoreSnap, setConfirmRestoreSnap] = useState<LocalSnapshot | null>(
    null
  );
  const [isBusy, setIsBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = async () => {
    setImportError(null);
    setStatusMessage(null);
    try {
      const payload = await buildBackupPayload();
      const stamp = new Date().toISOString().slice(0, 10);
      downloadFile(
        JSON.stringify(payload, null, 2),
        `etcha-backup-${stamp}.json`,
        'application/json'
      );
      setStatusMessage('Exported EtchaHabitBackup v3 JSON.');
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Unable to export JSON backup.'
      );
    }
  };

  const handleExportCsv = (allHabits: boolean) => {
    setImportError(null);
    const csv = buildCsvExport(
      trackers,
      entries,
      allHabits ? undefined : selectedTrackerId
    );
    const stamp = new Date().toISOString().slice(0, 10);
    downloadFile(
      csv,
      allHabits ? `etcha-all-habits-${stamp}.csv` : `etcha-habit-${stamp}.csv`,
      'text/csv'
    );
    setStatusMessage(
      allHabits ? 'Exported all habits CSV.' : 'Exported current habit CSV.'
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    setStatusMessage(null);
    setConfirmReplaceImport(false);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBackupJson(text);
      setImportPreview(parsed);
    } catch (err) {
      setImportPreview(null);
      setImportError(
        err instanceof Error ? err.message : 'Unable to parse backup JSON.'
      );
    }
    e.target.value = '';
  };

  const handleConfirmImport = async (mode: 'merge' | 'replace') => {
    if (!importPreview || isBusy) return;
    setImportError(null);
    setStatusMessage(null);
    setIsBusy(true);
    try {
      await onApplyImport(importPreview, mode);
      setStatusMessage(
        mode === 'replace'
          ? `Restored ${importPreview.trackerCount} habits & ${importPreview.entryCount} entries (safety restore point saved first).`
          : `Merged ${importPreview.trackerCount} habits & ${importPreview.entryCount} entries cleanly.`
      );
      setImportPreview(null);
      setConfirmReplaceImport(false);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Failed to apply backup import.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleExecuteRestoreSnapshot = async (snap: LocalSnapshot) => {
    if (isBusy) return;
    setImportError(null);
    setStatusMessage(null);
    setIsBusy(true);
    try {
      await onRestoreSnapshot(snap);
      setConfirmRestoreSnap(null);
      setStatusMessage(
        `Restored snapshot "${snap.name}" (safety backup created beforehand).`
      );
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Failed to restore snapshot.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <MotionBackdrop
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 backdrop-blur-sm"
      onClick={onClose}
    >
      <MotionDialogPanel
        panelRef={dialogRef}
        ariaLabelledBy="backup-modal-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl glass-modal"
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <div>
            <h2
              id="backup-modal-title"
              className="text-lg font-bold"
              style={{ color: theme.textPrimary }}
            >
              Snapshots & Backups
            </h2>
            <p className="text-xs" style={{ color: theme.textSecondary }}>
              Full EtchaHabitBackup v3 compatibility with Android + local browser restore points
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
          {statusMessage && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-2xl px-4 py-2.5 text-xs font-semibold glass-elevated"
              style={{ color: accentSafe }}
            >
              {statusMessage}
            </div>
          )}

          {importError && (
            <div
              role="alert"
              className="rounded-2xl bg-red-500/15 px-4 py-2.5 text-xs font-semibold text-red-700 dark:text-red-400"
            >
              {importError}
            </div>
          )}

          {/* Import Preview & Confirm */}
          {importPreview && (
            <div className="rounded-2xl p-4 glass-elevated space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                  Confirm Backup Import
                </h3>
                <button
                  onClick={() => {
                    setImportPreview(null);
                    setConfirmReplaceImport(false);
                  }}
                  disabled={isBusy}
                  className="text-xs font-semibold"
                  style={{ color: theme.textSecondary }}
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl p-2.5 glass-subtle">
                  <span style={{ color: theme.textSecondary }}>Format</span>
                  <p className="font-bold" style={{ color: theme.textPrimary }}>
                    {importPreview.formatLabel}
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
                    {importPreview.trackerCount} habits · {importPreview.entryCount} logs ·{' '}
                    {importPreview.preferenceCount} prefs
                  </p>
                </div>
              </div>
              {importPreview.entryCount === 0 && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  Note: This backup file itself contains 0 habit log entries (only settings/habits).
                </p>
              )}
              {importPreview.warnings && importPreview.warnings.length > 0 && (
                <div className="rounded-xl bg-amber-500/12 p-3 text-xs text-amber-700 dark:text-amber-400 space-y-1">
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
                    disabled={isBusy}
                    className="min-h-[40px] flex-1 rounded-xl px-4 py-2 text-xs font-bold"
                    style={{ backgroundColor: theme.primary, color: onPrimary }}
                  >
                    {isBusy ? 'Importing...' : 'Merge Into Existing'}
                  </button>
                  <button
                    onClick={() => setConfirmReplaceImport(true)}
                    disabled={isBusy}
                    className="min-h-[40px] flex-1 rounded-xl px-4 py-2 text-xs font-bold glass-subtle text-red-700 dark:text-red-400"
                  >
                    Replace All Data...
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-red-700 dark:text-red-400 mt-0.5" />
                    <p className="text-xs leading-relaxed" style={{ color: theme.textPrimary }}>
                      Replacing will remove any local habits or logs not present in this file. An automatic local restore point will be saved first so you can undo if needed.
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      onClick={() => setConfirmReplaceImport(false)}
                      disabled={isBusy}
                      className="min-h-[36px] rounded-xl px-3.5 py-1.5 text-xs font-semibold glass-subtle"
                      style={{ color: theme.textPrimary }}
                    >
                      Back
                    </button>
                    <button
                      onClick={() => void handleConfirmImport('replace')}
                      disabled={isBusy}
                      className="min-h-[36px] rounded-xl bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white"
                    >
                      {isBusy ? 'Replacing...' : 'Confirm Replace All Data'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Export / Import JSON & CSV */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              onClick={() => void handleExportJson()}
              className="flex min-h-[52px] items-center gap-3 rounded-2xl p-3.5 text-left glass-subtle"
            >
              <Download className="h-5 w-5" style={{ color: accentSafe }} />
              <div>
                <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                  Export Etcha JSON (v3)
                </p>
                <p className="text-xs" style={{ color: theme.textSecondary }}>
                  Compatible with Etcha Android
                </p>
              </div>
            </button>

            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[52px] items-center gap-3 rounded-2xl p-3.5 text-left glass-subtle"
            >
              <Upload className="h-5 w-5" style={{ color: accentSafe }} />
              <div>
                <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                  Import Backup (.json)
                </p>
                <p className="text-xs" style={{ color: theme.textSecondary }}>
                  v3, Cloud, or Legacy v1 JSON
                </p>
              </div>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />

            <button
              onClick={() => handleExportCsv(true)}
              className="flex min-h-[52px] items-center gap-3 rounded-2xl p-3.5 text-left glass-subtle"
            >
              <FileSpreadsheet className="h-5 w-5" style={{ color: accentSafe }} />
              <div>
                <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                  Export All Habits CSV
                </p>
                <p className="text-xs" style={{ color: theme.textSecondary }}>
                  Spreadsheet-ready history
                </p>
              </div>
            </button>

            <button
              onClick={() => handleExportCsv(false)}
              className="flex min-h-[52px] items-center gap-3 rounded-2xl p-3.5 text-left glass-subtle"
            >
              <FileSpreadsheet className="h-5 w-5" style={{ color: accentSafe }} />
              <div>
                <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                  Export Current Habit CSV
                </p>
                <p className="text-xs" style={{ color: theme.textSecondary }}>
                  Selected habit entries only
                </p>
              </div>
            </button>

            <button
              onClick={() => {
                onClose();
                onOpenSyncModal();
              }}
              className="sm:col-span-2 flex min-h-[52px] items-center justify-between gap-3 rounded-2xl p-3.5 text-left glass-elevated"
            >
              <div className="flex items-center gap-3">
                <Cloud className="h-5 w-5" style={{ color: accentSafe }} />
                <div>
                  <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                    Cross-Device Sync (Cloud, Drive &amp; QR Link)
                  </p>
                  <p className="text-xs" style={{ color: theme.textSecondary }}>
                    Live cloud sync, Google Drive backups, and instant QR transfer
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold" style={{ color: accentSafe }}>
                Open
              </span>
            </button>
          </div>

          {/* Browser Restore Points */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4" style={{ color: accentSafe }} />
              <h3 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                Local Browser Restore Points
              </h3>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={snapshotName}
                onChange={(e) => setSnapshotName(e.target.value)}
                aria-label="Snapshot label"
                placeholder="Snapshot label (optional)..."
                className="h-10 flex-1 rounded-xl px-3.5 text-sm glass-subtle"
                style={{ color: theme.textPrimary }}
              />
              <button
                onClick={async () => {
                  setImportError(null);
                  setStatusMessage(null);
                  try {
                    await onCreateSnapshot(snapshotName);
                    setSnapshotName('');
                    setStatusMessage('Saved browser snapshot to IndexedDB.');
                  } catch (err) {
                    setImportError(
                      err instanceof Error ? err.message : 'Unable to save browser snapshot.'
                    );
                  }
                }}
                disabled={isBusy}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-bold"
                style={{ backgroundColor: theme.primary, color: onPrimary }}
              >
                <Plus className="h-4 w-4" />
                <span>Save Point</span>
              </button>
            </div>

            {confirmRestoreSnap && (
              <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2.5">
                <p className="text-xs leading-relaxed" style={{ color: theme.textPrimary }}>
                  Restore snapshot <strong>{confirmRestoreSnap.name}</strong> ({confirmRestoreSnap.trackerCount} habits, {confirmRestoreSnap.entryCount} logs)? A safety backup of your current state will be saved automatically first.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => setConfirmRestoreSnap(null)}
                    disabled={isBusy}
                    className="min-h-[34px] rounded-xl px-3 text-xs font-semibold glass-subtle"
                    style={{ color: theme.textPrimary }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => void handleExecuteRestoreSnapshot(confirmRestoreSnap)}
                    disabled={isBusy}
                    className="min-h-[34px] rounded-xl px-3.5 text-xs font-bold"
                    style={{ backgroundColor: theme.primary, color: onPrimary }}
                  >
                    {isBusy ? 'Restoring...' : 'Confirm Restore'}
                  </button>
                </div>
              </div>
            )}

            {snapshots.length === 0 ? (
              <p className="text-xs py-2" style={{ color: theme.textSecondary }}>
                No restore points saved yet. Save a point before making bulk changes.
              </p>
            ) : (
              <div className="space-y-2">
                {snapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="flex items-center justify-between gap-3 rounded-2xl p-3.5 glass-subtle"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold" style={{ color: theme.textPrimary }}>
                        {snap.name}
                      </p>
                      <p className="text-xs tabular-nums" style={{ color: theme.textSecondary }}>
                        {new Date(snap.createdAt).toLocaleString()} · {snap.trackerCount} habits ·{' '}
                        {snap.entryCount} logs
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        onClick={() => setConfirmRestoreSnap(snap)}
                        disabled={isBusy}
                        aria-label={`Restore snapshot ${snap.name}`}
                        title="Restore"
                        className="flex h-9 w-9 items-center justify-center rounded-xl glass-elevated"
                        style={{ color: accentSafe }}
                      >
                        <RotateCcw className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() =>
                          downloadFile(
                            snap.payloadJson,
                            `etcha-snapshot-${snap.id}.json`,
                            'application/json'
                          )
                        }
                        aria-label={`Download ${snap.name} JSON`}
                        title="Download JSON"
                        className="flex h-9 w-9 items-center justify-center rounded-xl glass-elevated"
                        style={{ color: theme.textPrimary }}
                      >
                        <Download className="h-4 w-4" />
                      </button>
                      {snap.id !== undefined && (
                        <button
                          onClick={async () => {
                            setImportError(null);
                            try {
                              await onDeleteSnapshot(snap.id!);
                              setStatusMessage(`Deleted restore point "${snap.name}".`);
                            } catch (err) {
                              setImportError(
                                err instanceof Error ? err.message : 'Unable to delete restore point.'
                              );
                            }
                          }}
                          disabled={isBusy}
                          aria-label={`Delete snapshot ${snap.name}`}
                          title="Delete snapshot"
                          className="flex h-9 w-9 items-center justify-center rounded-xl glass-elevated text-red-700 dark:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </MotionDialogPanel>
    </MotionBackdrop>
  );
};
