import { Tracker } from '../types/etcha';

export type OnboardingMode = 'clean' | 'starters' | 'sample';

export interface OnboardingSelection {
  mode: OnboardingMode;
  starterIds?: string[];
  createFirstHabitAfter?: boolean;
}

export interface StarterHabitTemplate {
  id: string;
  title: string;
  icon: string;
  summary: string;
}

export const STARTER_HABIT_TEMPLATES: StarterHabitTemplate[] = [
  {
    id: 'starter_walk',
    title: 'Morning Walk',
    icon: '🌱',
    summary: 'Daily morning habit · 25m focus',
  },
  {
    id: 'water',
    title: 'Hydration',
    icon: '💧',
    summary: 'Daily 8× tally · Anytime',
  },
  {
    id: 'reading',
    title: 'Evening Reading',
    icon: '📚',
    summary: 'Daily evening habit · 30m focus',
  },
  {
    id: 'sobriety',
    title: 'Smoke-Free',
    icon: '🚭',
    summary: 'Daily avoidance streak tracker',
  },
  {
    id: 'gym',
    title: 'Strength Training',
    icon: '🏋️‍♂️',
    summary: 'Weekly quota · 3 days per week',
  },
  {
    id: 'gardening',
    title: 'Tend Garden',
    icon: '🌿',
    summary: 'Custom days · Wed, Sat, Sun',
  },
];

export function filterSafeStarterInsertions(
  allStarters: Tracker[],
  selectedIds: string[],
  existingTrackers: Tracker[],
  today: string,
  now: number,
  deviceId?: string
): Tracker[] {
  const existingIds = new Set(existingTrackers.map((t) => t.id));
  const selectedSet = new Set(selectedIds);
  let nextSort =
    existingTrackers.reduce((max, t) => Math.max(max, t.sortOrder), -1) + 1;

  const toInsert: Tracker[] = [];
  for (const starter of allStarters) {
    if (!selectedSet.has(starter.id)) continue;
    if (existingIds.has(starter.id)) continue;
    toInsert.push({
      ...starter,
      sortOrder: nextSort++,
      createdDate: today,
      updatedAt: now,
      ...(deviceId ? { deviceId } : {}),
    });
  }
  return toInsert;
}

export function shouldShowFirstRunOnboarding(
  prefs: { has_seen_onboarding?: string },
  trackersCount: number,
  hasIncomingSyncPreview: boolean
): boolean {
  if (hasIncomingSyncPreview) return false;
  if (prefs.has_seen_onboarding === 'false') return true;
  if (trackersCount === 0 && prefs.has_seen_onboarding !== 'true') return true;
  return false;
}
