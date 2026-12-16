import React, { useRef } from 'react';
import { Check, X } from 'lucide-react';
import { FontKey } from '../../types/etcha';
import { useTheme } from '../../theme/ThemeProvider';
import { FONT_DEFINITIONS } from '../../theme/themes';
import { rgba } from '../../theme/contrast';
import { useDialogFocus } from '../../utils/a11y';
import { MotionBackdrop, MotionDialogPanel } from '../MotionPrimitives';

interface TypographyStudioModalProps {
  selectedFont: FontKey;
  onSelectFont: (font: FontKey) => void;
  onClose: () => void;
}

export const TypographyStudioModal: React.FC<TypographyStudioModalProps> = ({
  selectedFont,
  onSelectFont,
  onClose,
}) => {
  const { theme, accentSafe } = useTheme();
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, true);
  const activeDef =
    FONT_DEFINITIONS.find((f) => f.id === selectedFont) ?? FONT_DEFINITIONS[0];

  return (
    <MotionBackdrop
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <MotionDialogPanel
        panelRef={dialogRef}
        ariaLabelledBy="typography-studio-title"
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl glass-modal"
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <div>
            <h2
              id="typography-studio-title"
              className="text-lg font-bold"
              style={{ color: theme.textPrimary }}
            >
              Typography Studio
            </h2>
            <p className="text-xs" style={{ color: theme.textSecondary }}>
              Choose the typeface across your routines, calendar, and analytics
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Typography Studio"
            className="flex h-10 w-10 items-center justify-center rounded-xl glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Live Preview Card */}
          <div
            className="rounded-2xl p-4 glass-elevated space-y-2"
            style={{ fontFamily: activeDef.cssFamily }}
          >
            <p className="text-xs font-semibold" style={{ color: accentSafe }}>
              Live Preview · {activeDef.name}
            </p>
            <h3 className="text-xl font-bold" style={{ color: theme.textPrimary }}>
              Morning Walk · 21 Day Streak
            </h3>
            <p className="text-sm tabular-nums" style={{ color: theme.textSecondary }}>
              14 / 15 days consistent · 92% Habit Strength · 08:15 AM
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {FONT_DEFINITIONS.map((f) => {
              const active = f.id === selectedFont;
              return (
                <button
                  key={f.id}
                  onClick={() => onSelectFont(f.id)}
                  aria-pressed={active}
                  className="flex min-h-[64px] items-center justify-between gap-3 rounded-2xl p-4 text-left transition-all"
                  style={{
                    fontFamily: f.cssFamily,
                    backgroundColor: active
                      ? rgba(theme.primary, 0.14)
                      : rgba(theme.border, 0.05),
                    border: `1.5px solid ${
                      active ? theme.primary : rgba(theme.border, 0.14)
                    }`,
                  }}
                >
                  <div>
                    <p className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                      {f.name}
                    </p>
                    <p className="text-xs" style={{ color: theme.textSecondary }}>
                      {f.tagline}
                    </p>
                  </div>
                  {active && <Check className="h-4 w-4 shrink-0" style={{ color: accentSafe }} />}
                </button>
              );
            })}
          </div>
        </div>
      </MotionDialogPanel>
    </MotionBackdrop>
  );
};
