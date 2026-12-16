import React from 'react';
import { motion } from 'motion/react';
import { useTheme } from '../theme/ThemeProvider';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import {
  computeModalMotionVariants,
  getMotionTimings,
} from '../utils/motion';

interface MotionBackdropProps {
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
}

export const MotionBackdrop: React.FC<MotionBackdropProps> = ({
  children,
  onClick,
  className = 'fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm',
}) => {
  const { refreshRate } = useTheme();
  const prefersReduced = usePrefersReducedMotion();
  const timings = getMotionTimings(refreshRate, prefersReduced);
  const variants = computeModalMotionVariants('dialog', prefersReduced);

  return (
    <motion.div
      initial={variants.backdrop.initial}
      animate={variants.backdrop.animate}
      exit={variants.backdrop.exit}
      transition={timings.backdropTransition}
      className={className}
      onClick={onClick}
    >
      {children}
    </motion.div>
  );
};

interface MotionDialogPanelProps {
  children: React.ReactNode;
  variant?: 'dialog' | 'sheet';
  panelRef?: React.Ref<HTMLDivElement>;
  role?: 'dialog' | 'alertdialog';
  ariaLabelledBy?: string;
  className?: string;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}

export const MotionDialogPanel: React.FC<MotionDialogPanelProps> = ({
  children,
  variant = 'dialog',
  panelRef,
  role = 'dialog',
  ariaLabelledBy,
  className = '',
  onClick,
}) => {
  const { refreshRate } = useTheme();
  const prefersReduced = usePrefersReducedMotion();
  const timings = getMotionTimings(refreshRate, prefersReduced);
  const variants = computeModalMotionVariants(variant, prefersReduced);

  return (
    <motion.div
      ref={panelRef}
      role={role}
      aria-modal="true"
      aria-labelledby={ariaLabelledBy}
      tabIndex={-1}
      initial={variants.panel.initial}
      animate={variants.panel.animate}
      exit={variants.panel.exit}
      transition={variant === 'sheet' ? timings.sheetSpring : timings.dialogSpring}
      className={className}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(e);
      }}
    >
      {children}
    </motion.div>
  );
};

interface MotionFormDialogPanelProps {
  children: React.ReactNode;
  variant?: 'dialog' | 'sheet';
  formRef?: React.Ref<HTMLFormElement>;
  ariaLabelledBy?: string;
  className?: string;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
}

export const MotionFormDialogPanel: React.FC<MotionFormDialogPanelProps> = ({
  children,
  variant = 'dialog',
  formRef,
  ariaLabelledBy,
  className = '',
  onSubmit,
}) => {
  const { refreshRate } = useTheme();
  const prefersReduced = usePrefersReducedMotion();
  const timings = getMotionTimings(refreshRate, prefersReduced);
  const variants = computeModalMotionVariants(variant, prefersReduced);

  return (
    <motion.form
      ref={formRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={ariaLabelledBy}
      tabIndex={-1}
      onSubmit={onSubmit}
      initial={variants.panel.initial}
      animate={variants.panel.animate}
      exit={variants.panel.exit}
      transition={variant === 'sheet' ? timings.sheetSpring : timings.dialogSpring}
      className={className}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </motion.form>
  );
};
