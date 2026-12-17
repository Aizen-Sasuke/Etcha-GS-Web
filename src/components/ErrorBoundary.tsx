import React from 'react';
import {
  buildBackupPayload,
  DEFAULT_PREFERENCES,
  setPreferencesBulk,
} from '../db/database';
import { isChunkLoadError } from '../utils/lazyWithRetry';

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  statusMessage: string | null;
  actionError: string | null;
  isBusy: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      statusMessage: null,
      actionError: null,
      isBusy: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    // Keep error logging minimal and safe for browser diagnostics
    console.error('Etcha UI error boundary caught:', error, info.componentStack);
  }

  private handleTryAgain = () => {
    this.setState({
      hasError: false,
      error: null,
      statusMessage: null,
      actionError: null,
    });
  };

  private handleReload = () => {
    window.location.reload();
  };

  private handleExportEmergencyBackup = async () => {
    this.setState({ isBusy: true, actionError: null, statusMessage: null });
    try {
      const payload = await buildBackupPayload();
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `etcha-emergency-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      this.setState({
        statusMessage: `Exported ${payload.trackers.length} habit(s) and ${payload.entries.length} log(s) safely.`,
      });
    } catch (err) {
      this.setState({
        actionError:
          err instanceof Error
            ? err.message
            : 'Unable to read local database for emergency backup.',
      });
    } finally {
      this.setState({ isBusy: false });
    }
  };

  private handleResetUiAndTimerState = async () => {
    this.setState({ isBusy: true, actionError: null, statusMessage: null });
    try {
      await setPreferencesBulk({
        active_focus_session_json: '',
        selected_theme: DEFAULT_PREFERENCES.selected_theme,
        selected_font: DEFAULT_PREFERENCES.selected_font,
        glass_render_mode: DEFAULT_PREFERENCES.glass_render_mode,
        selected_tracker_id: '',
      });
      this.setState({
        hasError: false,
        error: null,
        statusMessage: null,
        actionError: null,
      });
    } catch (err) {
      this.setState({
        actionError:
          err instanceof Error
            ? err.message
            : 'Unable to reset active timer/UI preferences.',
      });
    } finally {
      this.setState({ isBusy: false });
    }
  };

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const message =
      this.state.error?.message || 'An unexpected rendering error occurred.';
    const chunkFailure = isChunkLoadError(this.state.error);

    return (
      <div
        role="alert"
        className="flex min-h-screen items-center justify-center bg-[#EBE4D3] p-4 text-[#131311]"
      >
        <div className="w-full max-w-lg rounded-3xl border border-black/10 bg-white/95 p-6 shadow-xl space-y-4">
          <div className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wider text-[#C32021]">
              Recovery Mode
            </p>
            <h1 className="text-xl font-bold tracking-tight">
              {chunkFailure
                ? 'App view update or offline reload needed'
                : 'Something went wrong in Etcha'}
            </h1>
            <p className="text-sm text-black/70 leading-relaxed">
              {chunkFailure
                ? 'A lazy-loaded view could not be fetched (either a newer version was deployed or your connection dropped before caching). Your habits remain safe in IndexedDB — tap Reload App to refresh.'
                : 'Your habits and check-in history remain stored locally in IndexedDB. Try resuming, resetting the active timer/theme preferences, or downloading an emergency backup first.'}
            </p>
          </div>

          <div className="rounded-2xl bg-black/5 p-3 text-xs font-mono text-black/80 break-words">
            {message}
          </div>

          {this.state.statusMessage && (
            <div className="rounded-2xl bg-emerald-500/15 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
              {this.state.statusMessage}
            </div>
          )}

          {this.state.actionError && (
            <div className="rounded-2xl bg-red-500/15 px-3.5 py-2.5 text-xs font-semibold text-red-700">
              {this.state.actionError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 pt-1">
            <button
              type="button"
              disabled={this.state.isBusy}
              onClick={this.handleTryAgain}
              className="min-h-[42px] rounded-2xl bg-[#131311] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              Try Again
            </button>
            <button
              type="button"
              disabled={this.state.isBusy}
              onClick={this.handleReload}
              className="min-h-[42px] rounded-2xl border border-black/15 bg-black/5 px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              Reload App
            </button>
            <button
              type="button"
              disabled={this.state.isBusy}
              onClick={() => void this.handleExportEmergencyBackup()}
              className="min-h-[42px] rounded-2xl border border-black/15 bg-white px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              Export Emergency Backup (.json)
            </button>
            <button
              type="button"
              disabled={this.state.isBusy}
              onClick={() => void this.handleResetUiAndTimerState()}
              className="min-h-[42px] rounded-2xl border border-[#C32021]/30 bg-[#C32021]/10 px-4 py-2 text-xs font-semibold text-[#C32021] disabled:opacity-50"
            >
              Reset Timer &amp; UI Preferences
            </button>
          </div>
        </div>
      </div>
    );
  }
}
