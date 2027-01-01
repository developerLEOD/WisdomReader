import React, { useEffect, useRef } from 'react';
import { useLanguage } from '../context/LanguageContext';

export const CustomCursor: React.FC = () => {
  const { reducedMotion } = useLanguage();
  const posRef = useRef<HTMLDivElement | null>(null);
  const dotRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!finePointer) {
      document.documentElement.classList.remove('has-custom-cursor');
      return;
    }

    const posEl = posRef.current;
    const dotEl = dotRef.current;
    if (!posEl || !dotEl) return;

    let visible = false;
    let hoveringInteractive = false;
    let pressed = false;

    let targetX = -100;
    let targetY = -100;
    let currentX = -100;
    let currentY = -100;
    let rafId = 0;

    const applyPosition = () => {
      posEl.style.opacity = visible ? '1' : '0';
      posEl.style.transform = `translate3d(${currentX.toFixed(2)}px, ${currentY.toFixed(2)}px, 0) translate(-50%, -50%)`;
    };

    const applyVisualScale = () => {
      const scale = pressed ? 0.78 : hoveringInteractive ? 1.55 : 1;
      dotEl.style.transform = `scale(${scale})`;
    };

    const tick = () => {
      const speed = reducedMotion ? 1 : 0.42;
      currentX += (targetX - currentX) * speed;
      currentY += (targetY - currentY) * speed;
      applyPosition();

      if (Math.abs(targetX - currentX) > 0.15 || Math.abs(targetY - currentY) > 0.15) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        currentX = targetX;
        currentY = targetY;
        applyPosition();
        rafId = 0;
      }
    };

    const scheduleTick = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const checkInteractive = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el || typeof el.closest !== 'function') return false;
      return Boolean(
        el.closest('button, a, [role="button"], input, textarea, select, label, [data-interactive="true"]')
      );
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      if (!visible) {
        visible = true;
        currentX = e.clientX;
        currentY = e.clientY;
        document.documentElement.classList.add('has-custom-cursor');
        applyPosition();
      }
      targetX = e.clientX;
      targetY = e.clientY;
      hoveringInteractive = checkInteractive(e.target);
      applyVisualScale();
      scheduleTick();
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      pressed = true;
      applyVisualScale();
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      pressed = false;
      hoveringInteractive = checkInteractive(e.target);
      applyVisualScale();
    };

    const handlePointerLeave = () => {
      visible = false;
      pressed = false;
      hoveringInteractive = false;
      document.documentElement.classList.remove('has-custom-cursor');
      applyPosition();
      applyVisualScale();
    };

    const handleTouchStart = () => {
      handlePointerLeave();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('pointerup', handlePointerUp, { passive: true });
    document.documentElement.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('blur', handlePointerLeave);
    window.addEventListener('touchstart', handleTouchStart, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      document.documentElement.classList.remove('has-custom-cursor');
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      document.documentElement.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('blur', handlePointerLeave);
      window.removeEventListener('touchstart', handleTouchStart);
    };
  }, [reducedMotion]);

  return (
    <div
      ref={posRef}
      aria-hidden="true"
      className="no-print pointer-events-none fixed top-0 left-0 z-[9999] opacity-0 will-change-transform transition-opacity duration-150 ease-out"
    >
      <span
        ref={dotRef}
        className="block w-4 h-4 rounded-full bg-[#F7F04C] border-2 border-black shadow-[0_2px_8px_rgba(0,0,0,0.22)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.35),0_2px_8px_rgba(0,0,0,0.5)] will-change-transform transition-transform duration-150 ease-out"
      />
    </div>
  );
};
