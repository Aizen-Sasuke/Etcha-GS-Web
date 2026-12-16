import React, { useRef } from 'react';
import { Crown, ShieldCheck, Snowflake, Sparkles, X } from 'lucide-react';
import { PreferencesMap } from '../../types/etcha';
import { useTheme } from '../../theme/ThemeProvider';
import { rgba } from '../../theme/contrast';
import { getEffectiveTodayDate, isFrozenOnDate } from '../../utils/habits';
import { useDialogFocus } from '../../utils/a11y';
import { MotionBackdrop, MotionDialogPanel } from '../MotionPrimitives';

interface SupporterVaultModalProps {
  prefs: PreferencesMap;
  onActivateSupporter: (tier: 'coffee' | 'builder' | 'champion') => void;
  onToggleBadge: () => void;
  onReplenishFreezes: (amount: number) => void;
  onFreezeToday: () => void;
  onClose: () => void;
}

const TIERS: {
  id: 'coffee' | 'builder' | 'champion';
  icon: string;
  title: string;
  desc: string;
  freezes: number;
}[] = [
  {
    id: 'coffee',
    icon: '☕',
    title: 'Coffee Cheer',
    desc: 'Unlocks all 14 VIP & Retro themes + Supporter emblem',
    freezes: 3,
  },
  {
    id: 'builder',
    icon: '🚀',
    title: 'Daily Builder',
    desc: 'Full VIP theme library + 6 Streak Freezes in vault',
    freezes: 6,
  },
  {
    id: 'champion',
    icon: '💎',
    title: 'Streak Champion',
    desc: 'Everything unlocked + 12 Streak Freezes in vault',
    freezes: 12,
  },
];

export const SupporterVaultModal: React.FC<SupporterVaultModalProps> = ({
  prefs,
  onActivateSupporter,
  onToggleBadge,
  onReplenishFreezes,
  onFreezeToday,
  onClose,
}) => {
  const { theme, onPrimary, accentSafe } = useTheme();
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, true);
  const isSupporter = prefs.is_supporter === 'true';
  const badgeOn = prefs.supporter_badge_enabled !== 'false';
  const vaultFreezes = parseInt(prefs.supporter_vault_freezes || '0', 10) || 0;
  const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
  const todayStr = getEffectiveTodayDate(rollover);
  const todayFrozen = isFrozenOnDate(todayStr, prefs);

  return (
    <MotionBackdrop
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 backdrop-blur-sm"
      onClick={onClose}
    >
      <MotionDialogPanel
        panelRef={dialogRef}
        ariaLabelledBy="supporter-vault-title"
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl glass-modal"
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <div className="flex items-center gap-2.5">
            <Crown className="h-5 w-5" style={{ color: accentSafe }} />
            <div>
              <h2
                id="supporter-vault-title"
                className="text-lg font-bold"
                style={{ color: theme.textPrimary }}
              >
                Supporter & Freeze Vault
              </h2>
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                VIP themes, supporter emblem, and streak protection
              </p>
            </div>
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
          {/* Streak Freeze Vault */}
          <div className="rounded-2xl p-4 glass-elevated space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Snowflake className="h-5 w-5 text-sky-400" />
                <div>
                  <h3 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                    Streak Freeze Vault
                  </h3>
                  <p className="text-xs tabular-nums" style={{ color: theme.textSecondary }}>
                    {vaultFreezes} {vaultFreezes === 1 ? 'freeze' : 'freezes'} available
                  </p>
                </div>
              </div>
              <button
                disabled={vaultFreezes <= 0 || todayFrozen}
                onClick={onFreezeToday}
                className="min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-bold disabled:opacity-45"
                style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}
              >
                {todayFrozen ? 'Today Protected ✓' : 'Freeze Today'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-xs" style={{ color: theme.textSecondary }}>
                Top up local vault freezes anytime
              </span>
              <button
                onClick={() => onReplenishFreezes(3)}
                className="rounded-xl px-3 py-1.5 text-xs font-semibold glass-subtle"
                style={{ color: accentSafe }}
              >
                +3 Freezes
              </button>
            </div>
          </div>

          {/* Supporter Emblem Toggle */}
          {isSupporter && (
            <div className="flex items-center justify-between rounded-2xl p-4 glass-subtle">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-5 w-5" style={{ color: accentSafe }} />
                <div>
                  <p className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                    Supporter Emblem (💎)
                  </p>
                  <p className="text-xs" style={{ color: theme.textSecondary }}>
                    Display emblem beside your app header
                  </p>
                </div>
              </div>
              <button
                onClick={onToggleBadge}
                aria-pressed={badgeOn}
                className="rounded-xl px-3.5 py-1.5 text-xs font-bold"
                style={{
                  backgroundColor: badgeOn ? theme.primary : rgba(theme.border, 0.14),
                  color: badgeOn ? onPrimary : theme.textPrimary,
                }}
              >
                {badgeOn ? 'Shown' : 'Hidden'}
              </button>
            </div>
          )}

          {/* Supporter Modes */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: theme.textSecondary }}>
              <Sparkles className="h-3.5 w-3.5" />
              <span>Supporter Modes</span>
            </div>

            {TIERS.map((tier) => {
              const active = isSupporter && prefs.supporter_tier === tier.id;
              return (
                <button
                  key={tier.id}
                  onClick={() => onActivateSupporter(tier.id)}
                  aria-pressed={active}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl p-4 text-left transition-transform active:scale-[0.99]"
                  style={{
                    backgroundColor: active
                      ? rgba(theme.primary, 0.16)
                      : rgba(theme.border, 0.06),
                    border: `1.5px solid ${
                      active ? theme.primary : rgba(theme.border, 0.16)
                    }`,
                  }}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-2xl">{tier.icon}</span>
                    <div>
                      <p className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                        {tier.title}
                      </p>
                      <p className="text-xs" style={{ color: theme.textSecondary }}>
                        {tier.desc}
                      </p>
                    </div>
                  </div>
                  <span
                    className="shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold"
                    style={{
                      backgroundColor: active ? theme.primary : rgba(theme.border, 0.12),
                      color: active ? onPrimary : theme.textPrimary,
                    }}
                  >
                    {active ? 'Active' : 'Activate'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </MotionDialogPanel>
    </MotionBackdrop>
  );
};
