import { useEffect, useRef } from 'react';
import { useLanguage } from '../context/LanguageContext';

interface ActiveState {
  el: HTMLElement;
  tx: number;
  ty: number;
  prevTransform: string;
  prevTransition: string;
  prevWillChange: string;
  releaseTimer: number | null;
}

const TRACK_TRANSITION = 'transform 140ms ease-out';
const RELEASE_TRANSITION = 'transform 520ms cubic-bezier(0.1, 1.21, 0.74, 0.95)';

function isEligibleButton(el: HTMLElement | null): el is HTMLElement {
  if (!el) return false;
  if (el.dataset.magneticCustom === 'true') return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  if (el instanceof HTMLButtonElement && el.disabled) return false;
  return true;
}

export const GlobalMagneticButtons = () => {
  const { reducedMotion } = useLanguage();
  const activeRef = useRef<ActiveState | null>(null);
  const cleanupTimersRef = useRef<Map<HTMLElement, number>>(new Map());

  useEffect(() => {
    const releaseElement = (state: ActiveState, immediate = false) => {
      const { el, prevTransform, prevTransition, prevWillChange } = state;
      if (state.releaseTimer !== null) {
        window.clearTimeout(state.releaseTimer);
        state.releaseTimer = null;
      }

      const existingCleanup = cleanupTimersRef.current.get(el);
      if (existingCleanup !== undefined) {
        window.clearTimeout(existingCleanup);
      }

      if (immediate) {
        el.style.transform = prevTransform;
        el.style.transition = prevTransition;
        el.style.willChange = prevWillChange;
        cleanupTimersRef.current.delete(el);
        return;
      }

      el.style.transition = prevTransition
        ? `${prevTransition}, ${RELEASE_TRANSITION}`
        : RELEASE_TRANSITION;
      el.style.transform = prevTransform || 'translate3d(0px, 0px, 0px)';

      const timer = window.setTimeout(() => {
        el.style.transform = prevTransform;
        el.style.transition = prevTransition;
        el.style.willChange = prevWillChange;
        cleanupTimersRef.current.delete(el);
      }, 560);
      cleanupTimersRef.current.set(el, timer);
    };

    const releaseActive = (immediate = false) => {
      if (activeRef.current) {
        releaseElement(activeRef.current, immediate);
        activeRef.current = null;
      }
    };

    if (reducedMotion) {
      releaseActive(true);
      return;
    }

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;

      const targetNode = e.target as HTMLElement | null;
      const candidate = targetNode?.closest?.('button, [role="button"]') as HTMLElement | null;

      if (!isEligibleButton(candidate)) {
        releaseActive(false);
        return;
      }

      let state = activeRef.current;

      if (!state || state.el !== candidate) {
        releaseActive(false);

        // Cancel any pending reset timer on this newly re-entered button
        const pendingCleanup = cleanupTimersRef.current.get(candidate);
        if (pendingCleanup !== undefined) {
          window.clearTimeout(pendingCleanup);
          cleanupTimersRef.current.delete(candidate);
        }

        // Preserve any original inline styles (avoid stacking on custom transforms)
        const existingInlineTransform = candidate.style.transform;
        const isOurResetTransform = existingInlineTransform === 'translate3d(0px, 0px, 0px)';

        state = {
          el: candidate,
          tx: 0,
          ty: 0,
          prevTransform: isOurResetTransform ? '' : existingInlineTransform,
          prevTransition: candidate.style.transition,
          prevWillChange: candidate.style.willChange,
          releaseTimer: null,
        };
        activeRef.current = state;
      }

      const rect = candidate.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      // Subtract the current magnetic offset so the center stays stable
      const baseCenterX = rect.left - state.tx + rect.width / 2;
      const baseCenterY = rect.top - state.ty + rect.height / 2;
      const dx = e.clientX - baseCenterX;
      const dy = e.clientY - baseCenterY;

      // Proportional magnetic range so tiny icons, pills, and wide rows all feel natural
      const isLarge = rect.width > 360 || rect.height > 120;
      const strength = isLarge ? 0.06 : 0.24;
      const maxX = isLarge ? 6 : Math.min(11, Math.max(5.5, rect.width * 0.14));
      const maxY = isLarge ? 4.5 : Math.min(9, Math.max(5, rect.height * 0.18));

      const tx = Math.max(-maxX, Math.min(maxX, dx * strength));
      const ty = Math.max(-maxY, Math.min(maxY, dy * strength));

      state.tx = tx;
      state.ty = ty;

      candidate.style.willChange = 'transform';
      candidate.style.transition = state.prevTransition
        ? `${state.prevTransition}, ${TRACK_TRANSITION}`
        : TRACK_TRANSITION;
      candidate.style.transform = state.prevTransform
        ? `${state.prevTransform} translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0px)`
        : `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0px)`;
    };

    const handlePointerLeave = () => releaseActive(false);
    const handleScroll = () => releaseActive(false);
    const handleBlur = () => releaseActive(true);
    const handleClick = () => {
      // Gently release if a click triggers removal/disable of the active button
      window.setTimeout(() => {
        const state = activeRef.current;
        if (state && (!document.body.contains(state.el) || !isEligibleButton(state.el))) {
          releaseActive(true);
        }
      }, 0);
    };

    document.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('blur', handleBlur);
    document.addEventListener('click', handleClick, true);

    return () => {
      document.removeEventListener('pointermove', handlePointerMove);
      document.documentElement.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('click', handleClick, true);
      releaseActive(true);
      cleanupTimersRef.current.forEach(timer => window.clearTimeout(timer));
      cleanupTimersRef.current.clear();
    };
  }, [reducedMotion]);

  return null;
};
