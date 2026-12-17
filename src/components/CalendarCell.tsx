import React, { useRef } from 'react';
import { motion } from 'motion/react';
import { Check, Snowflake, X } from 'lucide-react';
import { CellShape, CheckmarkStyle } from '../types/etcha';
import { useTheme } from '../theme/ThemeProvider';
import { contrastOn, rgba } from '../theme/contrast';
import { buildCalendarCellAriaLabel } from '../utils/a11y';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { getMotionTimings } from '../utils/motion';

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

export const CalendarCell: React.FC<CalendarCellProps> = React.memo(({
  dayNum,
  dateString,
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
  const { theme, isLockedPack, refreshRate } = useTheme();
  const prefersReduced = usePrefersReducedMotion();
  const timings = getMotionTimings(refreshRate, prefersReduced);
  const pressTimer = useRef<number | null>(null);
  const longPressed = useRef(false);

  const packShape = isLockedPack ? theme.packCellShape : undefined;
  const effectiveCheckmarkStyle: CheckmarkStyle = isLockedPack
    ? theme.id === 'apocalyptic_overgrown'
      ? 'cross'
      : theme.id === 'liquid_mercury' || theme.id === 'bioluminescent_abyss'
      ? 'ring'
      : 'tick'
    : checkmarkStyle;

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
    if (packShape) return '0px';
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
    Boolean(packShape) ||
    cellShape === 'circle' ||
    cellShape === 'pill' ||
    cellShape === 'diamond';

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
  let borderColor = isToday ? fillColor : rgba(theme.border, 0.22);

  if (isFuture) {
    bgStyle = rgba(theme.border, 0.03);
    textColor = rgba(theme.textSecondary, 0.45);
    borderColor = rgba(theme.border, 0.09);
  } else if (isCompletedVisual) {
    if (
      effectiveCheckmarkStyle === 'filled' ||
      effectiveCheckmarkStyle === 'tick' ||
      effectiveCheckmarkStyle === 'cross' ||
      effectiveCheckmarkStyle === 'number'
    ) {
      bgStyle = fillColor;
      textColor = onFillColor;
      borderColor = fillColor;
    } else if (effectiveCheckmarkStyle === 'ring') {
      bgStyle = rgba(fillColor, 0.16);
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

  const usesSvgShape = Boolean(packShape) || cellShape === 'diamond';

  const renderPackSvg = () => {
    const sw = isToday || (effectiveCheckmarkStyle === 'ring' && isCompletedVisual) ? 5 : 2.5;
    switch (packShape) {
      case 'crystal_hex':
        return (
          <>
            <path
              d="M50 4 L90 27 L90 73 L50 96 L10 73 L10 27 Z"
              fill={bgStyle}
              stroke={borderColor}
              strokeWidth={sw}
              strokeLinejoin="round"
            />
            <path
              d="M50 4 L50 22 M90 27 L74 36 M10 27 L26 36"
              stroke="rgba(255,255,255,0.45)"
              strokeWidth="1.5"
            />
          </>
        );
      case 'melting_blob':
        return (
          <>
            <path
              d="M14 9 C34 4 74 6 87 15 C95 23 95 62 88 76 C85 85 82 95 76 95 C70 95 70 83 58 82 C46 81 43 96 35 96 C27 96 28 84 18 81 C7 78 5 57 7 32 C8 16 7 11 14 9 Z"
              fill={bgStyle}
              stroke={borderColor}
              strokeWidth={sw}
              strokeLinejoin="round"
            />
            <path
              d="M24 17 Q46 13 68 18"
              stroke="rgba(255,255,255,0.7)"
              strokeWidth="2.5"
              strokeLinecap="round"
              fill="none"
            />
          </>
        );
      case 'raindrop':
        return (
          <>
            <path
              d="M50 5 C66 26 88 47 88 64 A38 31 0 1 1 12 64 C12 47 34 26 50 5 Z"
              fill={bgStyle}
              stroke={borderColor}
              strokeWidth={sw}
              strokeLinejoin="round"
            />
            <path
              d="M29 54 Q26 67 35 76"
              stroke="rgba(255,255,255,0.55)"
              strokeWidth="2.4"
              strokeLinecap="round"
              fill="none"
            />
          </>
        );
      case 'moss_stone':
        return (
          <>
            {/* Chipped stone slab */}
            <path
              d="M12 7 L84 6 L94 18 L92 84 L80 93 L16 94 L6 82 L8 17 Z"
              fill={bgStyle}
              stroke={borderColor}
              strokeWidth={sw}
              strokeLinejoin="round"
            />
            {/* Organic creeping moss clusters over stone corners */}
            <path
              d="M6 26 Q10 10 26 7 Q34 10 29 18 Q21 20 17 28 Q9 32 6 26 Z"
              fill={isCompletedVisual ? '#bef264' : '#65a30d'}
              fillOpacity={isFuture ? 0.25 : 0.82}
            />
            <path
              d="M66 93 Q80 94 92 82 Q90 70 81 74 Q74 82 64 85 Z"
              fill={isCompletedVisual ? '#a3e635' : '#4d7c0f'}
              fillOpacity={isFuture ? 0.2 : 0.78}
            />
            <circle
              cx="23"
              cy="13"
              r="3"
              fill="#84cc16"
              fillOpacity={isFuture ? 0.2 : 0.75}
            />
          </>
        );
      case 'mercury_orb':
        return (
          <>
            <circle
              cx="50"
              cy="50"
              r="43"
              fill={bgStyle}
              stroke={borderColor}
              strokeWidth={sw}
            />
            <path
              d="M27 28 A28 28 0 0 1 66 24"
              stroke="rgba(255,255,255,0.75)"
              strokeWidth="3"
              strokeLinecap="round"
              fill="none"
            />
          </>
        );
      case 'sonar_node':
        return (
          <>
            <path
              d="M24 6 L76 6 L94 24 L94 76 L76 94 L24 94 L6 76 L6 24 Z"
              fill={bgStyle}
              stroke={borderColor}
              strokeWidth={sw}
            />
            <circle
              cx="50"
              cy="50"
              r="31"
              fill="none"
              stroke={isCompletedVisual ? fillColor : 'rgba(45,212,191,0.32)'}
              strokeWidth={isCompletedVisual ? 2.5 : 1.3}
            />
          </>
        );
      case 'sakura_petal':
        return (
          <>
            <path
              d="M50 8 C55 15 62 15 68 11 C84 21 92 43 86 67 C81 85 65 94 50 91 C35 94 19 85 14 67 C8 43 16 21 32 11 C38 15 45 15 50 8 Z"
              fill={bgStyle}
              stroke={borderColor}
              strokeWidth={sw}
              strokeLinejoin="round"
            />
          </>
        );
      case 'ember_shard':
        return (
          <>
            <path
              d="M22 6 L82 10 L94 52 L76 92 L18 90 L6 48 Z"
              fill={bgStyle}
              stroke={borderColor}
              strokeWidth={sw}
              strokeLinejoin="round"
            />
            <path
              d="M82 10 L66 26 L72 38"
              stroke="#fde047"
              strokeOpacity={isFuture ? 0.25 : 0.78}
              strokeWidth="1.8"
              strokeLinecap="round"
              fill="none"
            />
          </>
        );
      case 'prism_gem':
        return (
          <>
            <path
              d="M30 6 L70 6 L94 34 L94 68 L70 94 L30 94 L6 68 L6 34 Z"
              fill={bgStyle}
              stroke={borderColor}
              strokeWidth={sw}
            />
            <path
              d="M30 6 L36 30 L64 30 L70 6 M6 34 L36 30 M94 34 L64 30"
              stroke="rgba(255,255,255,0.38)"
              strokeWidth="1.4"
              fill="none"
            />
          </>
        );
      default:
        return (
          <path
            d="M50 4 Q54 4 58 8 L92 42 Q96 46 96 50 Q96 54 92 58 L58 92 Q54 96 50 96 Q46 96 42 92 L8 58 Q4 54 4 50 Q4 46 8 42 L42 8 Q46 4 50 4 Z"
            fill={bgStyle}
            stroke={borderColor}
            strokeWidth={sw}
          />
        );
    }
  };

  return (
    <motion.button
      type="button"
      disabled={isFuture}
      whileHover={!isFuture && !prefersReduced ? { scale: 1.07, y: -2 } : undefined}
      whileTap={!isFuture && !prefersReduced ? { scale: 0.88 } : undefined}
      transition={timings.microSpring}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
      onPointerDown={handlePointerDown}
      onPointerUp={clearTimer}
      onPointerLeave={clearTimer}
      onPointerCancel={clearTimer}
      aria-label={buildCalendarCellAriaLabel({
        dateString,
        count,
        targetCount,
        isFuture,
        isScheduled,
        isFrozen,
        isVacation,
        isPaused,
        isBadHabit,
        moodEmoji,
        hasNotes,
      })}
      title={
        isFuture
          ? 'Upcoming'
          : `${dayNum}: ${
              isBadHabit
                ? count > 0
                  ? `${count} relapse${count === 1 ? '' : 's'}`
                  : 'Clean day'
                : `${count}/${targetCount}`
            }${isPaused ? ' (Paused)' : ''}${isFrozen ? ' (Frozen)' : ''}`
      }
      className="group relative flex aspect-square w-full min-h-[40px] items-center justify-center disabled:cursor-default"
      style={{
        borderRadius: radiusStyle(),
        backgroundColor: usesSvgShape ? 'transparent' : bgStyle,
        border: usesSvgShape
          ? 'none'
          : isToday
          ? `2px solid ${borderColor}`
          : effectiveCheckmarkStyle === 'ring' && isCompletedVisual
          ? `2.5px solid ${borderColor}`
          : `1px solid ${borderColor}`,
        color: textColor,
      }}
    >
      {/* Bespoke SVG shape when using an Aizen's touch Pack or Diamond cell */}
      {usesSvgShape && (
        <svg
          viewBox="0 0 100 100"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          {renderPackSvg()}
        </svg>
      )}

      {/* Center Content */}
      <motion.div
        key={`${isCompletedVisual}_${count}_${effectiveCheckmarkStyle}`}
        initial={prefersReduced ? false : { scale: 0.72, opacity: 0.5 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={timings.microSpring}
        className="relative z-10 flex flex-col items-center justify-center leading-none"
      >
        {isCompletedVisual && effectiveCheckmarkStyle === 'tick' ? (
          <div className="flex flex-col items-center">
            <Check className="h-4 w-4 md:h-5 md:w-5 stroke-[2.75]" />
            {!isCurvedOrDiamond && (
              <span className="mt-0.5 text-[10px] md:text-[11px] font-semibold tabular-nums opacity-85">
                {dayNum}
              </span>
            )}
          </div>
        ) : isCompletedVisual && effectiveCheckmarkStyle === 'cross' ? (
          <div className="flex flex-col items-center">
            <X className="h-4 w-4 md:h-5 md:w-5 stroke-[2.75]" />
            {!isCurvedOrDiamond && (
              <span className="mt-0.5 text-[10px] md:text-[11px] font-semibold tabular-nums opacity-85">
                {dayNum}
              </span>
            )}
          </div>
        ) : isCompletedVisual && effectiveCheckmarkStyle === 'dot' ? (
          <div className="flex flex-col items-center gap-1">
            <span className="text-xs md:text-sm font-bold tabular-nums">{dayNum}</span>
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: fillColor }}
            />
          </div>
        ) : isCompletedVisual && effectiveCheckmarkStyle === 'bar' ? (
          <div className="flex w-6 md:w-8 flex-col items-center gap-1">
            <span className="text-xs md:text-sm font-bold tabular-nums">{dayNum}</span>
            <span
              className="h-1 w-full rounded-full"
              style={{ backgroundColor: fillColor }}
            />
          </div>
        ) : isCompletedVisual && effectiveCheckmarkStyle === 'number' ? (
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
      </motion.div>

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
    </motion.button>
  );
});
