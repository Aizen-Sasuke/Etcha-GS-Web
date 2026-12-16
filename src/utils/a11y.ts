import { useEffect } from 'react';
import { formatDisplayDate } from './habits';

export interface CalendarCellLabelInput {
  dateString: string;
  count: number;
  targetCount: number;
  isFuture: boolean;
  isScheduled: boolean;
  isFrozen: boolean;
  isVacation: boolean;
  isPaused: boolean;
  isBadHabit: boolean;
  moodEmoji: string | null;
  hasNotes: boolean;
}

export function buildCalendarCellAriaLabel(input: CalendarCellLabelInput): string {
  const dateLabel = formatDisplayDate(input.dateString);
  if (input.isFuture) {
    return `${dateLabel}, upcoming`;
  }

  const parts: string[] = [dateLabel];
  if (input.isBadHabit) {
    if (input.count > 0) {
      parts.push(`${input.count} relapse${input.count === 1 ? '' : 's'}`);
    } else {
      parts.push('clean day');
    }
  } else if (input.count >= input.targetCount) {
    parts.push(`completed ${input.count} of ${input.targetCount}`);
  } else if (input.count > 0) {
    parts.push(`partial ${input.count} of ${input.targetCount}`);
  } else {
    parts.push(input.isScheduled ? 'not completed' : 'rest day');
  }

  if (input.isPaused) parts.push('paused');
  if (input.isVacation) parts.push('vacation mode');
  if (input.isFrozen) parts.push('streak frozen');
  if (input.moodEmoji) parts.push(`mood ${input.moodEmoji}`);
  if (input.hasNotes) parts.push('journal note attached');

  return parts.join(', ');
}

/**
 * Moves focus into an open modal dialog container (or its initial heading/first focusable control)
 * and restores focus to the trigger element when the dialog unmounts.
 */
export function useDialogFocus(
  containerRef: React.RefObject<HTMLElement | null>,
  isOpen = true
): void {
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const container = containerRef.current;

    const raf = window.requestAnimationFrame(() => {
      if (!container) return;
      if (!container.contains(document.activeElement)) {
        const focusable = container.querySelector<HTMLElement>(
          'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable) {
          focusable.focus({ preventScroll: true });
        } else {
          container.focus({ preventScroll: true });
        }
      }
    });

    return () => {
      window.cancelAnimationFrame(raf);
      if (prevFocused && typeof prevFocused.focus === 'function' && prevFocused.isConnected) {
        prevFocused.focus({ preventScroll: true });
      }
    };
  }, [containerRef, isOpen]);
}
