import React, { useEffect, useMemo, useRef } from 'react';
import { useLanguage } from '../context/LanguageContext';

interface KineticDisplayTitleProps {
  lines: string[];
  active?: boolean;
  className?: string;
  onClick?: () => void;
  restWeight?: number;
  minProximityWeight?: number;
  repelRadius?: number;
  repelStrength?: number;
  wordClassNames?: string[];
}

interface CharNodeRefs {
  outer: HTMLSpanElement | null;
  floatEl: HTMLSpanElement | null;
  inner: HTMLSpanElement | null;
  currentX: number;
  currentY: number;
  vx: number;
  vy: number;
  floatBlend: number;
  currentWeight: number;
}

// Evaluates a cubic-bezier(x1, y1, x2, y2) curve height y for normalized input t in [0, 1]
function evalCubicBezier(x1: number, y1: number, x2: number, y2: number, t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  let u = clamped;
  for (let i = 0; i < 6; i++) {
    const inv = 1 - u;
    const x = 3 * inv * inv * u * x1 + 3 * inv * u * u * x2 + u * u * u - clamped;
    const dx = 3 * inv * inv * x1 + 6 * inv * u * (x2 - x1) + 3 * u * u * (1 - x2);
    if (Math.abs(dx) < 1e-5) break;
    u = Math.max(0, Math.min(1, u - x / dx));
  }
  const inv = 1 - u;
  return 3 * inv * inv * u * y1 + 3 * inv * u * u * y2 + u * u * u;
}

export const KineticDisplayTitle: React.FC<KineticDisplayTitleProps> = ({
  lines,
  active = true,
  className = '',
  onClick,
  restWeight = 900,
  minProximityWeight = 200,
  repelRadius = 215,
  repelStrength = 68,
  wordClassNames,
}) => {
  const { reducedMotion } = useLanguage();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const charsRef = useRef<CharNodeRefs[]>([]);

  const parsedLines = useMemo(() => {
    let globalCharIndex = 0;
    return lines.map(line => {
      const words = line.split(' ').filter(Boolean);
      return words.map((word, wIdx) => ({
        word,
        isLastWord: wIdx === words.length - 1,
        chars: Array.from(word).map(ch => ({
          ch,
          idx: globalCharIndex++,
        })),
      }));
    });
  }, [lines]);

  useEffect(() => {
    const snapToRest = () => {
      charsRef.current.forEach(item => {
        if (!item) return;
        item.currentX = 0;
        item.currentY = 0;
        item.vx = 0;
        item.vy = 0;
        item.floatBlend = 0;
        item.currentWeight = restWeight;
        if (item.outer) {
          item.outer.style.transform = 'translate3d(0px, 0px, 0px)';
        }
        if (item.floatEl) {
          item.floatEl.style.transform = 'translate3d(0px, 0px, 0px) rotate(0deg)';
        }
        if (item.inner) {
          item.inner.style.fontVariationSettings = `'wght' ${restWeight}`;
          item.inner.style.fontWeight = String(restWeight);
        }
      });
    };

    if (reducedMotion || !active) {
      snapToRest();
      return;
    }

    let rafId = 0;
    let pointerX = -9999;
    let pointerY = -9999;
    let pointerActive = false;

    const stepPhysics = (now: number) => {
      rafId = 0;
      const heading = headingRef.current;
      if (!heading) return;

      const hRect = heading.getBoundingClientRect();
      const zonePad = repelRadius + 80;
      const insideZone =
        pointerActive &&
        pointerX >= hRect.left - zonePad &&
        pointerX <= hRect.right + zonePad &&
        pointerY >= hRect.top - zonePad &&
        pointerY <= hRect.bottom + zonePad;

      let stillMoving = false;
      let stillFloating = false;

      charsRef.current.forEach((item, idx) => {
        if (!item || !item.outer || !item.inner) return;

        let targetX = 0;
        let targetY = 0;
        let targetWeight = restWeight;
        let targetFloat = 0;

        if (insideZone) {
          const rect = item.outer.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            // Compute original resting center so moving away never triggers feedback jitter
            const restCx = rect.left - item.currentX + rect.width / 2;
            const restCy = rect.top - item.currentY + rect.height / 2;

            const dx = restCx - pointerX;
            const dy = restCy - pointerY;
            const dist = Math.hypot(dx, dy);

            if (dist < repelRadius) {
              const rawT = Math.max(0, Math.min(1, 1 - dist / repelRadius));
              // Smooth ease-in-out spatial falloff for far slow drift & continuous float scaling
              const proximityFactor = rawT * rawT * (3 - 2 * rawT);

              if (dist > 0.5) {
                targetX = (dx / dist) * repelStrength * proximityFactor;
                targetY = (dy / dist) * repelStrength * proximityFactor;
              }

              // Floating magnitude scales monotonically with cursor proximity to this individual letter
              targetFloat = proximityFactor;

              // Custom cubic-bezier curve shaping for letter weight decrease (900 -> 200)
              const weightCurve = Math.max(
                0,
                Math.min(1, evalCubicBezier(0.1, 1.21, 0.74, 0.95, rawT))
              );
              targetWeight = restWeight - (restWeight - minProximityWeight) * weightCurve;
            }
          }
        }

        // Critically damped spring integrator -> true smooth ease-in and ease-out without bounce
        item.vx = item.vx * 0.78 + (targetX - item.currentX) * 0.012;
        item.vy = item.vy * 0.78 + (targetY - item.currentY) * 0.012;
        item.currentX += item.vx;
        item.currentY += item.vy;

        // Smooth bezier-paced weight settle
        item.currentWeight += (targetWeight - item.currentWeight) * 0.085;

        // Float intensity eases continuously toward cursor proximity for this letter
        item.floatBlend += (targetFloat - item.floatBlend) * 0.075;

        const donePos =
          Math.abs(targetX - item.currentX) < 0.08 &&
          Math.abs(targetY - item.currentY) < 0.08 &&
          Math.abs(item.vx) < 0.04 &&
          Math.abs(item.vy) < 0.04;
        const doneWeight = Math.abs(targetWeight - item.currentWeight) < 0.5;
        const doneFloat = targetFloat === 0 && item.floatBlend < 0.004;

        if (donePos) {
          item.currentX = targetX;
          item.currentY = targetY;
          item.vx = 0;
          item.vy = 0;
        }
        if (doneWeight) {
          item.currentWeight = targetWeight;
        }
        if (doneFloat) {
          item.floatBlend = 0;
        }

        if (!donePos || !doneWeight) {
          stillMoving = true;
        }
        if (item.floatBlend > 0.004) {
          stillFloating = true;
        }

        item.outer.style.transform = `translate3d(${item.currentX.toFixed(2)}px, ${item.currentY.toFixed(2)}px, 0px)`;

        if (item.floatEl) {
          if (item.floatBlend > 0.004) {
            const phase = idx * 1.18;
            const freqY = 0.0023 + (idx % 5) * 0.00026;
            const freqX = 0.0017 + (idx % 4) * 0.00021;
            const amp = item.floatBlend;
            const floatY =
              (Math.sin(now * freqY + phase) * 13.5 +
                Math.sin(now * (freqY * 0.61) + phase * 1.7) * 4.5) *
              amp;
            const floatX = Math.cos(now * freqX + phase * 0.85) * 8.5 * amp;
            const floatRot = Math.sin(now * (freqY * 0.82) + phase * 1.3) * 6.5 * amp;
            item.floatEl.style.transform = `translate3d(${floatX.toFixed(2)}px, ${floatY.toFixed(2)}px, 0px) rotate(${floatRot.toFixed(2)}deg)`;
          } else {
            item.floatEl.style.transform = 'translate3d(0px, 0px, 0px) rotate(0deg)';
          }
        }

        const roundedW = Math.round(item.currentWeight);
        item.inner.style.fontVariationSettings = `'wght' ${roundedW}`;
        item.inner.style.fontWeight = String(roundedW);
      });

      if (stillMoving || stillFloating || insideZone) {
        rafId = window.requestAnimationFrame(stepPhysics);
      }
    };

    const wakeLoop = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(stepPhysics);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      pointerActive = true;
      pointerX = e.clientX;
      pointerY = e.clientY;
      wakeLoop();
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        pointerActive = true;
        pointerX = e.touches[0].clientX;
        pointerY = e.touches[0].clientY;
        wakeLoop();
      }
    };

    const handlePointerLeave = () => {
      pointerActive = false;
      pointerX = -9999;
      pointerY = -9999;
      wakeLoop();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handlePointerLeave, { passive: true });
    document.documentElement.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('blur', handlePointerLeave);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handlePointerLeave);
      document.documentElement.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('blur', handlePointerLeave);
    };
  }, [active, reducedMotion, restWeight, minProximityWeight, repelRadius, repelStrength]);

  return (
    <h1 ref={headingRef} onClick={onClick} className={className}>
      <span className="sr-only">{lines.join(' ')}</span>
      <span aria-hidden="true">
        {parsedLines.map((lineWords, lineIdx) => (
          <span key={lineIdx} className="block">
            {lineWords.map((w, wIdx) => (
              <React.Fragment key={wIdx}>
                <span className={`inline-block whitespace-nowrap ${wordClassNames?.[lineIdx] || ''}`}>
                  {w.chars.map(({ ch, idx }) => (
                    <span
                      key={idx}
                      ref={el => {
                        if (!charsRef.current[idx]) {
                          charsRef.current[idx] = {
                            outer: el,
                            floatEl: null,
                            inner: null,
                            currentX: 0,
                            currentY: 0,
                            vx: 0,
                            vy: 0,
                            floatBlend: 0,
                            currentWeight: restWeight,
                          };
                        } else {
                          charsRef.current[idx].outer = el;
                        }
                      }}
                      className="inline-block will-change-transform"
                    >
                      <span
                        ref={el => {
                          if (!charsRef.current[idx]) {
                            charsRef.current[idx] = {
                              outer: null,
                              floatEl: el,
                              inner: null,
                              currentX: 0,
                              currentY: 0,
                              vx: 0,
                              vy: 0,
                              floatBlend: 0,
                              currentWeight: restWeight,
                            };
                          } else {
                            charsRef.current[idx].floatEl = el;
                          }
                        }}
                        className="inline-block will-change-transform"
                      >
                        <span
                          ref={el => {
                            if (!charsRef.current[idx]) {
                              charsRef.current[idx] = {
                                outer: null,
                                floatEl: null,
                                inner: el,
                                currentX: 0,
                                currentY: 0,
                                vx: 0,
                                vy: 0,
                                floatBlend: 0,
                                currentWeight: restWeight,
                              };
                            } else {
                              charsRef.current[idx].inner = el;
                            }
                          }}
                          style={{
                            fontWeight: restWeight,
                            fontVariationSettings: `'wght' ${restWeight}`,
                          }}
                          className="inline-block"
                        >
                          {ch}
                        </span>
                      </span>
                    </span>
                  ))}
                </span>
                {!w.isLastWord && <span className="inline-block w-[0.26em]">&nbsp;</span>}
              </React.Fragment>
            ))}
          </span>
        ))}
      </span>
    </h1>
  );
};
