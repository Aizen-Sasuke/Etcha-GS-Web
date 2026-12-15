export type TrackerType = 'good' | 'misc' | 'bad';
export type FrequencyType = 'daily' | 'weekdays' | 'custom_days' | 'weekly_quota';
export type TimeOfDay = 'anytime' | 'morning' | 'afternoon' | 'evening';

export type FontKey =
  | 'space_grotesk'
  | 'plus_jakarta_sans'
  | 'outfit'
  | 'inter'
  | 'sora'
  | 'jetbrains_mono'
  | 'serif'
  | 'default';

export type GlassRenderMode = 'auto' | 'optical' | 'blur';
export type AnimationRefreshRate = '60' | '100' | '120';

export type CellShape =
  | 'rounded_square'
  | 'square'
  | 'circle'
  | 'squircle'
  | 'pill'
  | 'diamond';

export type CheckmarkStyle =
  | 'tick'
  | 'cross'
  | 'dot'
  | 'number'
  | 'filled'
  | 'ring'
  | 'bar';

export type ThemeCategory =
  | 'aizens_touch'
  | 'light'
  | 'dark'
  | 'glass'
  | 'elemental'
  | 'retro'
  | 'vip';

export type GlassMaterialVariant =
  | 'none'
  | 'frost_ice'
  | 'summer_melt'
  | 'storm_rain'
  | 'apocalyptic_moss'
  | 'liquid_mercury'
  | 'bioluminescent'
  | 'sakura_twilight'
  | 'obsidian_magma'
  | 'holo_prism';

export type ThemeEffect =
  | 'none'
  | 'aurora_plasma'
  | 'frozen_liquid'
  | 'volcano_magma'
  | 'cosmic_prism'
  | 'rain_lightning'
  | 'heat_melt'
  | 'apocalyptic_ash'
  | 'liquid_mercury'
  | 'bioluminescent'
  | 'sakura_petals'
  | 'obsidian_embers'
  | 'holo_beams';

export type AizenPackCellShape =
  | 'crystal_hex'
  | 'melting_blob'
  | 'raindrop'
  | 'moss_stone'
  | 'mercury_orb'
  | 'sonar_node'
  | 'sakura_petal'
  | 'ember_shard'
  | 'prism_gem';

export interface ThemeDefinition {
  id: string;
  name: string;
  category: ThemeCategory;
  isDark: boolean;
  isGlass?: boolean;
  alpha?: number;
  isSupporterOnly?: boolean;
  badge?: string;
  effect?: ThemeEffect;
  materialVariant?: GlassMaterialVariant;
  displayFont?: string;
  packFontCss?: string;
  packCellShape?: AizenPackCellShape;
  packSummary?: string;
  background: string;
  card: string;
  primary: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  ambientStart?: string;
  ambientEnd?: string;
  ambientHighlight?: string;
  ambientTertiary?: string;
}

export interface Tracker {
  id: string;
  title: string;
  icon: string;
  sortOrder: number;
  accentColor: string | null;
  type: TrackerType;
  frequencyType: FrequencyType;
  targetDays: string; // e.g. "MON,TUE,WED,THU,FRI,SAT,SUN"
  targetCount: number;
  timeOfDay: TimeOfDay;
  weeklyTarget: number; // 0..7
  isArchived: boolean;
  reminderEnabled: boolean;
  reminderTime: string; // "HH:mm"
  pausedUntilDate: string | null; // "YYYY-MM-DD"
  pausedFromDate?: string | null; // "YYYY-MM-DD"
  pausedRanges?: { start: string; end: string }[];
  pausedDates?: string[];
  createdDate?: string | null; // "YYYY-MM-DD"
  defaultFocusMinutes: number; // 5..180
  updatedAt?: number;
  deviceId?: string;
}

export interface HabitEntry {
  id?: number;
  dateString: string; // "YYYY-MM-DD"
  count: number;
  timestamp: number;
  notes: string | null;
  trackerId: string;
  updatedAt?: number;
  deviceId?: string;
}

export interface PreferencesMap {
  selected_tracker_id: string;
  selected_theme: string;
  favorite_themes: string; // CSV
  custom_primary_color: string;
  custom_background_color: string;
  selected_font: FontKey;
  calendar_cell_shape: CellShape;
  checkmark_style: CheckmarkStyle;
  day_rollover_hour: string; // "0".."4"
  celebrations_enabled: string; // "true"|"false"
  ambient_motion_enabled: string; // "true"|"false"
  reminders_enabled: string; // "true"|"false"
  reminder_time: string; // "21:00"
  streak_freeze_date: string; // "" or "YYYY-MM-DD"
  streak_freeze_history: string; // CSV of YYYY-MM-DD
  is_supporter: string; // "true"|"false"
  supporter_tier: string; // "coffee"|"builder"|"champion"|""
  supporter_vault_freezes: string; // number string
  supporter_badge_enabled: string; // "true"|"false"
  vacation_enabled: string; // "true"|"false"
  vacation_start_date: string;
  vacation_end_date: string;
  demo_banner_dismissed: string; // "true"|"false"
  has_seen_onboarding: string; // "true"|"false"
  glass_render_mode: GlassRenderMode;
  animation_refresh_rate: AnimationRefreshRate;
  theme_tab_order: string;
  active_focus_session_json: string;
}

export interface FocusSessionState {
  trackerId: string;
  mode: 'pomodoro' | 'countdown' | 'stopwatch';
  phase: 'focus' | 'break';
  isRunning: boolean;
  durationSeconds: number;
  elapsedSeconds: number;
  lastTickAt: number;
  completedCycles: number;
}

export interface LocalSnapshot {
  id?: number;
  name: string;
  createdAt: number;
  trackerCount: number;
  entryCount: number;
  payloadJson: string;
}

export interface BackupPayload {
  app: string;
  version: number;
  exported_at: string;
  deviceName?: string;
  trackers: Tracker[];
  entries: HabitEntry[];
  preferences: Record<string, string>;
}

export interface ParsedBackupPreview {
  formatLabel: string;
  version: number;
  exportedAt: string;
  deviceName: string;
  trackerCount: number;
  entryCount: number;
  preferenceCount: number;
  warnings?: string[];
  skippedTrackers?: number;
  skippedEntries?: number;
  checksum?: string;
  payload: BackupPayload;
}

export type SyncEntityType = 'tracker' | 'entry' | 'preference';

export interface SyncQueueItem {
  opKey: string;
  entityType: SyncEntityType;
  entityId: string;
  action: 'upsert' | 'delete';
  updatedAt: number;
  deviceId: string;
  retryCount: number;
  nextRetryAt: number;
  lastError: string | null;
  ownerUid: string | null;
}

export interface SyncTombstone {
  key: string; // `${entityType}:${entityId}`
  entityType: SyncEntityType;
  entityId: string;
  deletedAt: number;
  updatedAt: number;
  deviceId: string;
}

export interface SyncBaselineRecord {
  key: string; // `${entityType}:${entityId}`
  entityType: SyncEntityType;
  entityId: string;
  ownerUid: string;
  lastSyncedUpdatedAt: number;
  deleted: boolean;
  snapshotJson: string;
}

export interface SyncConflict {
  id: string; // `${entityType}:${entityId}`
  entityType: 'tracker' | 'entry';
  entityId: string;
  title: string;
  reason: string;
  localUpdatedAt: number;
  remoteUpdatedAt: number;
  localDeleted: boolean;
  remoteDeleted: boolean;
  localData: Tracker | HabitEntry | null;
  remoteData: Tracker | HabitEntry | null;
  detectedAt: number;
}

export type SyncStatusState =
  | 'signed_out'
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'offline_queued'
  | 'error'
  | 'conflict'
  | 'account_mismatch';

export interface SyncStatusSnapshot {
  state: SyncStatusState;
  uid: string | null;
  email: string | null;
  displayName: string | null;
  isOnline: boolean;
  pendingCount: number;
  conflictCount: number;
  lastSyncedAt: number | null;
  lastError: string | null;
  accountMismatch: {
    previousUid: string;
    previousEmail: string | null;
    incomingUid: string;
    incomingEmail: string | null;
  } | null;
}

export type MainTab = 'home' | 'analytics' | 'history' | 'settings';

export interface MoodOption {
  emoji: string;
  label: string;
}

export const MOOD_OPTIONS: MoodOption[] = [
  { emoji: '😊', label: 'Proud' },
  { emoji: '⚡', label: 'Energized' },
  { emoji: '🧘', label: 'Calm' },
  { emoji: '🌧️', label: 'Struggled' },
  { emoji: '🎯', label: 'Focused' },
];
