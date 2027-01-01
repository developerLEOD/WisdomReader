import { useEffect, useRef } from 'react';
import { useLanguage } from '../context/LanguageContext';

interface ActiveState {
  el: HTMLElement;
  pointerType: string;
  startX: number;
  startY: number;
  tx: number;
  ty: number;
  scale: number;
  prevTransform: string;
  prevTransition: string;
  prevWillChange: string;
  releaseTimer: number | null;
}

const TRACK_TRANSITION = 'transform 140ms ease-out';
const TOUCH_TRACK_TRANSITION = 'transform 85ms cubic-bezier(0.2, 0.9, 0.3, 1)';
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

    const startTracking = (candidate: HTMLElement, clientX: number, clientY: number, pointerType: string): ActiveState => {
      let state = activeRef.current;

      if (!state || state.el !== candidate) {
        releaseActive(false);

        const pendingCleanup = cleanupTimersRef.current.get(candidate);
        if (pendingCleanup !== undefined) {
          window.clearTimeout(pendingCleanup);
          cleanupTimersRef.current.delete(candidate);
        }

        const existingInlineTransform = candidate.style.transform;
        const isOurResetTransform = existingInlineTransform === 'translate3d(0px, 0px, 0px)';

        state = {
          el: candidate,
          pointerType,
          startX: clientX,
          startY: clientY,
          tx: 0,
          ty: 0,
          scale: 1,
          prevTransform: isOurResetTransform ? '' : existingInlineTransform,
          prevTransition: candidate.style.transition,
          prevWillChange: candidate.style.willChange,
          releaseTimer: null,
        };
        activeRef.current = state;
      }

      return state;
    };

    const applyMagnetic = (state: ActiveState, clientX: number, clientY: number, scale = 1) => {
      const candidate = state.el;
      const rect = candidate.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const baseCenterX = rect.left - state.tx + rect.width / 2;
      const baseCenterY = rect.top - state.ty + rect.height / 2;
      const dx = clientX - baseCenterX;
      const dy = clientY - baseCenterY;

      const isLarge = rect.width > 360 || rect.height > 120;
      const strength = isLarge ? 0.06 : 0.24;
      const maxX = isLarge ? 6 : Math.min(11, Math.max(5.5, rect.width * 0.14));
      const maxY = isLarge ? 4.5 : Math.min(9, Math.max(5, rect.height * 0.18));

      const tx = Math.max(-maxX, Math.min(maxX, dx * strength));
      const ty = Math.max(-maxY, Math.min(maxY, dy * strength));

      state.tx = tx;
      state.ty = ty;
      state.scale = scale;

      const motionTransform =
        scale !== 1
          ? `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0px) scale(${scale})`
          : `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0px)`;

      const trackCurve = state.pointerType === 'mouse' ? TRACK_TRANSITION : TOUCH_TRACK_TRANSITION;
      candidate.style.willChange = 'transform';
      candidate.style.transition = state.prevTransition
        ? `${state.prevTransition}, ${trackCurve}`
        : trackCurve;
      candidate.style.transform = state.prevTransform
        ? `${state.prevTransform} ${motionTransform}`
        : motionTransform;
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      const targetNode = e.target as HTMLElement | null;
      const candidate = targetNode?.closest?.('button, [role="button"]') as HTMLElement | null;
      if (!isEligibleButton(candidate)) return;

      const state = startTracking(candidate, e.clientX, e.clientY, e.pointerType);
      applyMagnetic(state, e.clientX, e.clientY, 0.96);
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') {
        const targetNode = e.target as HTMLElement | null;
        const candidate = targetNode?.closest?.('button, [role="button"]') as HTMLElement | null;

        if (!isEligibleButton(candidate)) {
          releaseActive(false);
          return;
        }

        const state = startTracking(candidate, e.clientX, e.clientY, 'mouse');
        applyMagnetic(state, e.clientX, e.clientY, 1);
        return;
      }

      // Touch / pen tracking while pressed
      const state = activeRef.current;
      if (!state || state.pointerType === 'mouse') return;
      const movedDist = Math.hypot(e.clientX - state.startX, e.clientY - state.startY);
      if (movedDist > 24) {
        // Finger is scrolling — release immediately so page scroll stays effortless
        releaseActive(false);
        return;
      }
      applyMagnetic(state, e.clientX, e.clientY, 0.96);
    };

    const handleTouchRelease = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      if (activeRef.current) {
        releaseActive(false);
      }
    };

    const handlePointerLeave = () => releaseActive(false);
    const handleScroll = () => releaseActive(false);
    const handleBlur = () => releaseActive(true);
    const handleClick = () => {
      window.setTimeout(() => {
        const state = activeRef.current;
        if (state && (!document.body.contains(state.el) || !isEligibleButton(state.el))) {
          releaseActive(true);
        }
      }, 0);
    };

    document.addEventListener('pointerdown', handlePointerDown, { passive: true });
    document.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerup', handleTouchRelease, { passive: true });
    document.addEventListener('pointercancel', handleTouchRelease, { passive: true });
    document.documentElement.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('blur', handleBlur);
    document.addEventListener('click', handleClick, true);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handleTouchRelease);
      document.removeEventListener('pointercancel', handleTouchRelease);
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
