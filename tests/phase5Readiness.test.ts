import 'fake-indexeddb/auto';
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyBackupImport,
  applyOnboardingSelection,
  clearDemoData,
  db,
  initializeDatabase,
  saveTrackerRecord,
} from '../src/db/database';
import {
  shouldShowFirstRunOnboarding,
  STARTER_HABIT_TEMPLATES,
} from '../src/utils/onboarding';
import { buildCalendarCellAriaLabel } from '../src/utils/a11y';
import { contrastRatio } from '../src/theme/contrast';
import { BackupPayload, Tracker } from '../src/types/etcha';

async function resetDb(): Promise<void> {
  await db.transaction(
    'rw',
    [db.trackers, db.entries, db.preferences, db.snapshots, db.syncQueue, db.tombstones],
    async () => {
      await db.trackers.clear();
      await db.entries.clear();
      await db.preferences.clear();
      await db.snapshots.clear();
      await db.syncQueue.clear();
      await db.tombstones.clear();
    }
  );
}

function makeUserTracker(id = 'user_custom_1', title = 'Custom Meditation'): Tracker {
  return {
    id,
    title,
    icon: '🧘',
    sortOrder: 0,
    accentColor: null,
    type: 'good',
    frequencyType: 'daily',
    targetDays: 'MON,TUE,WED,THU,FRI,SAT,SUN',
    targetCount: 1,
    timeOfDay: 'morning',
    weeklyTarget: 7,
    isArchived: false,
    reminderEnabled: false,
    reminderTime: '08:00',
    pausedUntilDate: null,
    defaultFocusMinutes: 15,
    createdDate: '2026-01-10',
  };
}

describe('Phase 5: Onboarding, Accessibility, Contrast & Release Readiness', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('starts brand-new app launches clean without auto-mixing sample logs', async () => {
    const data = await initializeDatabase({ seedOnEmpty: false });
    assert.equal(data.trackers.length, 0);
    assert.equal(data.entries.length, 0);
    assert.equal(data.preferences.has_seen_onboarding, 'false');
    assert.equal(data.preferences.demo_banner_dismissed, 'true');
    assert.equal(
      shouldShowFirstRunOnboarding(data.preferences, data.trackers.length, false),
      true
    );
  });

  it('preserves existing user data untouched and does not re-trigger onboarding', async () => {
    await saveTrackerRecord(makeUserTracker('existing_1', 'Daily Sketch'));
    await db.preferences.put({ key: 'selected_tracker_id', value: 'existing_1' });

    const data = await initializeDatabase({ seedOnEmpty: false });
    assert.equal(data.trackers.length, 1);
    assert.equal(data.trackers[0].title, 'Daily Sketch');
    assert.equal(data.preferences.has_seen_onboarding, 'true');
    assert.equal(
      shouldShowFirstRunOnboarding(data.preferences, data.trackers.length, false),
      false
    );
  });

  it('defers onboarding when opening an incoming sync link preview', () => {
    assert.equal(
      shouldShowFirstRunOnboarding({ has_seen_onboarding: 'false' }, 0, true),
      false
    );
    assert.equal(
      shouldShowFirstRunOnboarding({ has_seen_onboarding: 'true' }, 0, false),
      false
    );
  });

  it('supports clean start, fresh starter selection without fake history, and isolated demo clearing', async () => {
    await initializeDatabase({ seedOnEmpty: false });

    // 1. Clean start leaves 0 habits and marks onboarding seen
    await applyOnboardingSelection({ mode: 'clean', createFirstHabitAfter: false });
    let data = await initializeDatabase({ seedOnEmpty: false });
    assert.equal(data.trackers.length, 0);
    assert.equal(data.entries.length, 0);
    assert.equal(data.preferences.has_seen_onboarding, 'true');

    // 2. Add a custom user habit, then apply starter selection
    await saveTrackerRecord(makeUserTracker('my_guitar', 'Guitar Practice'));
    const chosenStarters = STARTER_HABIT_TEMPLATES.slice(0, 2).map((s) => s.id); // starter_walk, water
    await applyOnboardingSelection({ mode: 'starters', starterIds: chosenStarters });

    data = await initializeDatabase({ seedOnEmpty: false });
    const ids = data.trackers.map((t) => t.id);
    assert.ok(ids.includes('my_guitar'), 'existing user habit must remain intact');
    assert.ok(ids.includes('starter_walk'), 'starter walk should use distinct non-demo ID');
    assert.ok(ids.includes('water'));
    assert.equal(data.entries.length, 0, 'starter selection must never inject demo logs');

    // 3. Loading sample data and clearing it must preserve starter_walk & custom habits
    await applyOnboardingSelection({ mode: 'sample' });
    data = await initializeDatabase({ seedOnEmpty: false });
    assert.ok(data.trackers.some((t) => t.id === 'sample_mindful'));
    assert.ok(data.entries.some((e) => e.trackerId === 'sample_mindful'));

    await clearDemoData();
    data = await initializeDatabase({ seedOnEmpty: false });
    assert.equal(
      data.trackers.some((t) => t.id === 'sample_mindful'),
      false
    );
    assert.equal(
      data.entries.some((e) => e.trackerId === 'sample_mindful'),
      false
    );
    assert.ok(data.trackers.some((t) => t.id === 'my_guitar'));
    assert.ok(data.trackers.some((t) => t.id === 'starter_walk'));
  });

  it('marks has_seen_onboarding true when restoring or merging a backup', async () => {
    await initializeDatabase({ seedOnEmpty: false });
    const payload: BackupPayload = {
      app: 'Etcha',
      version: 3,
      exported_at: '2026-12-16T00:00:00.000Z',
      trackers: [makeUserTracker('restored_1', 'Restored Habit')],
      entries: [],
      preferences: { selected_theme: 'stone_editorial' },
    };

    await applyBackupImport(payload, 'replace', { createSafetySnapshot: false });
    const data = await initializeDatabase({ seedOnEmpty: false });
    assert.equal(data.preferences.has_seen_onboarding, 'true');
    assert.equal(data.trackers.length, 1);
  });

  it('generates informative CalendarCell screen-reader labels for all states', () => {
    const completedLabel = buildCalendarCellAriaLabel({
      dateString: '2026-12-15',
      count: 2,
      targetCount: 2,
      isFuture: false,
      isScheduled: true,
      isFrozen: true,
      isVacation: false,
      isPaused: false,
      isBadHabit: false,
      moodEmoji: '😊',
      hasNotes: true,
    });
    assert.match(completedLabel, /completed 2 of 2/i);
    assert.match(completedLabel, /streak frozen/i);
    assert.match(completedLabel, /journal note attached/i);

    const relapseLabel = buildCalendarCellAriaLabel({
      dateString: '2026-12-15',
      count: 1,
      targetCount: 1,
      isFuture: false,
      isScheduled: true,
      isFrozen: false,
      isVacation: false,
      isPaused: false,
      isBadHabit: true,
      moodEmoji: null,
      hasNotes: false,
    });
    assert.match(relapseLabel, /1 relapse/);

    const futureLabel = buildCalendarCellAriaLabel({
      dateString: '2026-12-20',
      count: 0,
      targetCount: 1,
      isFuture: true,
      isScheduled: true,
      isFrozen: false,
      isVacation: false,
      isPaused: false,
      isBadHabit: false,
      moodEmoji: null,
      hasNotes: false,
    });
    assert.match(futureLabel, /upcoming/i);
  });

  it('meets WCAG AA (>= 4.5:1) contrast for Freeze badge and error text tokens', () => {
    assert.ok(contrastRatio('#FFFFFF', '#0369A1') >= 4.5);
    assert.ok(contrastRatio('#B91C1C', '#EBE4D3') >= 4.5);
    assert.ok(contrastRatio('#F87171', '#0C0C10') >= 4.5);
  });

  it('verifies PWA manifest icons, metadata alignment, CSS reduced-motion/focus rules, and Vite prompt SW config', () => {
    const root = process.cwd();
    const metadata = JSON.parse(fs.readFileSync(path.join(root, 'metadata.json'), 'utf8'));
    const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const viteConfig = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
    const indexCss = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');

    assert.ok(indexHtml.includes(metadata.name));
    assert.ok(indexHtml.includes(metadata.description));

    for (const asset of [
      'public/icon.svg',
      'public/apple-touch-icon.png',
      'public/pwa-192x192.png',
      'public/pwa-512x512.png',
      'public/pwa-maskable-512x512.png',
    ]) {
      assert.ok(fs.existsSync(path.join(root, asset)), `Missing PWA icon asset: ${asset}`);
    }

    // Verify CSS texture references exist in public/assets/textures
    const textureMatches = Array.from(indexCss.matchAll(/url\(['"]?([^'")]+)['"]?\)/g))
      .map((m) => m[1])
      .filter((u) => u.includes('/assets/textures/'));
    assert.ok(textureMatches.length >= 6);
    for (const rel of textureMatches) {
      const cleaned = rel.replace(/^\/+/, '');
      assert.ok(
        fs.existsSync(path.join(root, 'public', cleaned)),
        `Missing texture SVG referenced in CSS: ${cleaned}`
      );
    }

    assert.ok(indexCss.includes('prefers-reduced-motion: reduce'));
    assert.ok(indexCss.includes(':focus-visible'));
    assert.ok(indexCss.includes('.skip-link'));
    assert.ok(viteConfig.includes("registerType: 'prompt'"));
    assert.ok(viteConfig.includes('navigateFallback'));
    assert.ok(viteConfig.includes('navigateFallbackDenylist'));
  });
});
