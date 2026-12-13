import React, { useRef } from 'react';
import { Check, Snowflake, X } from 'lucide-react';
import { CellShape, CheckmarkStyle } from '../types/etcha';
import { useTheme } from '../theme/ThemeProvider';
import { contrastOn, rgba } from '../theme/contrast';

interface CalendarCellProps {
  dayNum: number;
  dateString: string;
  count: number;
  targetCount: number;
  isToday: boolean;
  isFuture: boolean;
  isScheduled: boolean;
  isFrozen: boolean;
  isVacation: boolean;
  isPaused: boolean;
  isBadHabit: boolean;
  moodEmoji: string | null;
  hasNotes: boolean;
  habitAccent: string;
  cellShape: CellShape;
  checkmarkStyle: CheckmarkStyle;
  onClick: () => void;
  onQuickToggle: () => void;
}

export const CalendarCell: React.FC<CalendarCellProps> = ({
  dayNum,
  count,
  targetCount,
  isToday,
  isFuture,
  isScheduled,
  isFrozen,
  isVacation,
  isPaused,
  isBadHabit,
  moodEmoji,
  hasNotes,
  habitAccent,
  cellShape,
  checkmarkStyle,
  onClick,
  onQuickToggle,
}) => {
  const { theme } = useTheme();
  const pressTimer = useRef<number | null>(null);
  const longPressed = useRef(false);

  const completed = isBadHabit ? count > 0 : count >= targetCount;
  const partial = !isBadHabit && count > 0 && count < targetCount;
  const ratio = Math.min(1, count / Math.max(1, targetCount));

  const fillColor = isBadHabit
    ? count > 0
      ? '#DC2626'
      : habitAccent
    : habitAccent;

  const isCompletedVisual = isBadHabit ? count > 0 : completed;
  const onFillColor = contrastOn(fillColor);

  const radiusStyle = (): string => {
    switch (cellShape) {
      case 'square':
        return '3px';
      case 'circle':
        return '9999px';
      case 'squircle':
        return '16px';
      case 'pill':
        return '18px';
      case 'diamond':
        return '12px';
      case 'rounded_square':
      default:
        return '10px';
    }
  };

  const isCurvedOrDiamond =
    cellShape === 'circle' || cellShape === 'pill' || cellShape === 'diamond';

  const handlePointerDown = () => {
    if (isFuture) return;
    longPressed.current = false;
    pressTimer.current = window.setTimeout(() => {
      longPressed.current = true;
      onQuickToggle();
    }, 480);
  };

  const clearTimer = () => {
    if (pressTimer.current !== null) {
      clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  };

  const handleClick = () => {
    if (isFuture) return;
    if (longPressed.current) {
      longPressed.current = false;
      return;
    }
    onClick();
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    if (isFuture) return;
    e.preventDefault();
    onQuickToggle();
  };

  // Surface styling
  let bgStyle = rgba(theme.border, theme.isDark ? 0.14 : 0.06);
  let textColor = theme.textPrimary;
  let borderColor = isToday ? fillColor : rgba(theme.border, 0.16);

  if (isFuture) {
    bgStyle = rgba(theme.border, 0.03);
    textColor = rgba(theme.textSecondary, 0.45);
    borderColor = rgba(theme.border, 0.08);
  } else if (isCompletedVisual) {
    if (checkmarkStyle === 'filled' || checkmarkStyle === 'tick' || checkmarkStyle === 'cross' || checkmarkStyle === 'number') {
      bgStyle = fillColor;
      textColor = onFillColor;
      borderColor = fillColor;
    } else if (checkmarkStyle === 'ring') {
      bgStyle = rgba(fillColor, 0.14);
      borderColor = fillColor;
      textColor = theme.textPrimary;
    } else {
      bgStyle = rgba(fillColor, 0.2);
      borderColor = rgba(fillColor, 0.5);
      textColor = theme.textPrimary;
    }
  } else if (partial) {
    bgStyle = rgba(fillColor, 0.12 + ratio * 0.22);
    borderColor = rgba(fillColor, 0.55);
  } else if (isFrozen) {
    bgStyle = rgba('#38BDF8', 0.16);
    borderColor = rgba('#38BDF8', 0.6);
  } else if (isVacation || isPaused) {
    bgStyle = rgba(theme.textSecondary, 0.08);
  } else if (!isScheduled) {
    bgStyle = rgba(theme.border, 0.03);
    textColor = rgba(theme.textSecondary, 0.65);
  }

  return (
    <button
      type="button"
      disabled={isFuture}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
      onPointerDown={handlePointerDown}
      onPointerUp={clearTimer}
      onPointerLeave={clearTimer}
      onPointerCancel={clearTimer}
      title={
        isFuture
          ? 'Upcoming'
          : `${dayNum}: ${count}/${targetCount}${isFrozen ? ' (Frozen)' : ''}`
      }
      className="group relative flex aspect-square w-full min-h-[40px] items-center justify-center transition-transform duration-150 active:scale-95 disabled:cursor-default"
      style={{
        borderRadius: radiusStyle(),
        backgroundColor: cellShape === 'diamond' ? 'transparent' : bgStyle,
        border:
          cellShape === 'diamond'
            ? 'none'
            : isToday
            ? `2px solid ${borderColor}`
            : checkmarkStyle === 'ring' && isCompletedVisual
            ? `2.5px solid ${borderColor}`
            : `1px solid ${borderColor}`,
        color: textColor,
      }}
    >
      {/* Faceted SVG diamond backdrop when cellShape === 'diamond' */}
      {cellShape === 'diamond' && (
        <svg
          viewBox="0 0 100 100"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          <path
            d="M50 4 Q54 4 58 8 L92 42 Q96 46 96 50 Q96 54 92 58 L58 92 Q54 96 50 96 Q46 96 42 92 L8 58 Q4 54 4 50 Q4 46 8 42 L42 8 Q46 4 50 4 Z"
            fill={bgStyle}
            stroke={borderColor}
            strokeWidth={isToday || (checkmarkStyle === 'ring' && isCompletedVisual) ? 5 : 2.5}
          />
        </svg>
      )}

      {/* Center Content */}
      <div className="relative z-10 flex flex-col items-center justify-center leading-none">
        {isCompletedVisual && checkmarkStyle === 'tick' ? (
          <div className="flex flex-col items-center">
            <Check className="h-4 w-4 md:h-5 md:w-5 stroke-[2.75]" />
            {!isCurvedOrDiamond && (
              <span className="mt-0.5 text-[10px] md:text-[11px] font-semibold tabular-nums opacity-85">
                {dayNum}
              </span>
            )}
          </div>
        ) : isCompletedVisual && checkmarkStyle === 'cross' ? (
          <div className="flex flex-col items-center">
            <X className="h-4 w-4 md:h-5 md:w-5 stroke-[2.75]" />
            {!isCurvedOrDiamond && (
              <span className="mt-0.5 text-[10px] md:text-[11px] font-semibold tabular-nums opacity-85">
                {dayNum}
              </span>
            )}
          </div>
        ) : isCompletedVisual && checkmarkStyle === 'dot' ? (
          <div className="flex flex-col items-center gap-1">
            <span className="text-xs md:text-sm font-bold tabular-nums">{dayNum}</span>
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: fillColor }}
            />
          </div>
        ) : isCompletedVisual && checkmarkStyle === 'bar' ? (
          <div className="flex w-6 md:w-8 flex-col items-center gap-1">
            <span className="text-xs md:text-sm font-bold tabular-nums">{dayNum}</span>
            <span
              className="h-1 w-full rounded-full"
              style={{ backgroundColor: fillColor }}
            />
          </div>
        ) : isCompletedVisual && checkmarkStyle === 'number' ? (
          <div className="flex flex-col items-center">
            <span className="text-xs md:text-sm font-bold tabular-nums">
              {count > 1 ? `${count}×` : dayNum}
            </span>
          </div>
        ) : (
          <span
            className={`text-xs md:text-sm tabular-nums ${
              isToday ? 'font-bold' : 'font-semibold'
            }`}
          >
            {dayNum}
          </span>
        )}

        {/* Partial progress indicator */}
        {partial && (
          <span
            className="mt-0.5 text-[9px] md:text-[10px] font-bold tabular-nums"
            style={{ color: theme.textPrimary }}
          >
            {count}/{targetCount}
          </span>
        )}
      </div>

      {/* Corner badges — positioned safely inside shape bounds */}
      {!isFuture && (moodEmoji || isFrozen || hasNotes) && (
        <span
          className={`pointer-events-none absolute z-10 flex items-center gap-0.5 ${
            cellShape === 'diamond'
              ? 'top-[12%] left-1/2 -translate-x-1/2'
              : cellShape === 'circle' || cellShape === 'pill'
              ? 'top-1 right-1.5'
              : 'top-1 right-1'
          }`}
        >
          {isFrozen && (
            <Snowflake className="h-2.5 w-2.5 md:h-3 md:w-3 text-sky-400" />
          )}
          {moodEmoji && (
            <span className="text-[9px] md:text-[11px] leading-none">{moodEmoji}</span>
          )}
          {!moodEmoji && hasNotes && (
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor: isCompletedVisual ? onFillColor : fillColor,
              }}
            />
          )}
        </span>
      )}
    </button>
  );
};
