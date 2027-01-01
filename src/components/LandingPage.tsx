import React, { useEffect, useRef, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import wisdomReaderLogo from '../assets/wisdom-reader-logo.png';
import { KineticDisplayTitle } from './KineticDisplayTitle';

interface LandingPageProps {
  onEnterWorkspace: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onEnterWorkspace }) => {
  const { isDark, toggleTheme } = useTheme();
  const { reducedMotion } = useLanguage();
  const magnetWrapRef = useRef<HTMLDivElement | null>(null);
  const magnetTargetRef = useRef<HTMLDivElement | null>(null);
  const [isMagnetActive, setIsMagnetActive] = useState(false);
  const [isEntered, setIsEntered] = useState(false);

  useEffect(() => {
    if (reducedMotion) {
      setIsEntered(true);
      return;
    }
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setIsEntered(true));
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [reducedMotion]);

  const applyMagnetOffset = (clientX: number, clientY: number, scale = 1) => {
    if (reducedMotion) return;
    const zone = magnetWrapRef.current;
    const target = magnetTargetRef.current;
    if (!zone || !target) return;

    const rect = zone.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const dx = clientX - centerX;
    const dy = clientY - centerY;

    const tx = Math.max(-18, Math.min(18, dx * 0.3));
    const ty = Math.max(-14, Math.min(14, dy * 0.3));
    const tilt = Math.max(-4, Math.min(4, (dx / Math.max(rect.width, 1)) * 8));

    setIsMagnetActive(true);
    target.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) rotate(${tilt.toFixed(2)}deg) scale(${scale})`;
  };

  const handleMagnetDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    if (e.pointerType === 'mouse') return;
    applyMagnetOffset(e.clientX, e.clientY, 0.96);
  };

  const handleMagnetMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    applyMagnetOffset(e.clientX, e.clientY, e.pointerType === 'mouse' ? 1 : 0.96);
  };

  const handleMagnetLeave = () => {
    const target = magnetTargetRef.current;
    setIsMagnetActive(false);
    if (target) {
      target.style.transform = 'translate3d(0px, 0px, 0) rotate(0deg) scale(1)';
    }
  };

  return (
    <div dir="ltr" className="min-h-screen bg-white dark:bg-black text-black dark:text-white font-sans-ui flex flex-col transition-colors duration-200 overflow-x-clip">
      {/* Minimal Top Bar matching reference */}
      <header className="w-full px-5 sm:px-8 pt-5 pb-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 sm:gap-3.5 leading-none">
          <span className="inline-flex items-center justify-center shrink-0 dark:bg-white dark:rounded-md dark:px-1.5 dark:py-1 transition-colors">
            <img
              src={wisdomReaderLogo}
              alt="Wisdom Reader logo"
              className="h-7 sm:h-9 w-auto object-contain select-none"
              draggable={false}
            />
          </span>
          <div className="leading-none">
            <span className="block text-xl sm:text-[26px] font-bold tracking-[-0.04em] text-black dark:text-white">
              Wisdom Reader
            </span>
            <span className="block text-xs sm:text-[13px] font-normal tracking-[-0.01em] text-black dark:text-white -mt-2">
              By The Wisdom Lounge
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Light Mode' : 'Dark Mode'}
            className="min-h-[44px] min-w-[44px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black hover:border-black dark:hover:border-white text-black dark:text-white inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Pure Minimal Centered Typography Hero matching reference */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-8 pb-20 sm:pb-16">
        <div
          style={{
            opacity: isEntered ? 1 : 0,
            transform: isEntered
              ? 'translate3d(0px, 0px, 0px) scale(1)'
              : 'translate3d(0px, 24px, 0px) scale(0.95)',
          }}
          className="animated-text relative inline-block max-w-full"
        >
          <KineticDisplayTitle
            lines={['WISDOMFUL', 'READINGS']}
            active={isEntered}
            wordClassNames={[
              'lg:text-[162px] lg:leading-[134.08px]',
              'lg:text-[162px] lg:leading-[122.32px]',
            ]}
            className="text-center font-black uppercase text-black dark:text-white tracking-[-0.055em] leading-[0.84] select-none text-[13vw] sm:text-[11.8vw] lg:text-[11vw] xl:text-[148px]"
          />

          {/* Magnetic lemon-yellow pill anchored to bottom corner of READINGS */}
          <div
            ref={magnetWrapRef}
            onPointerDown={handleMagnetDown}
            onPointerMove={handleMagnetMove}
            onPointerUp={handleMagnetLeave}
            onPointerLeave={handleMagnetLeave}
            onPointerCancel={handleMagnetLeave}
            className="absolute right-0 sm:right-1 md:right-2 bottom-0 translate-y-[68%] sm:translate-y-[42%] md:translate-y-[32%] z-10 h-[114px] p-6 sm:p-8 -m-6 sm:-m-8 touch-manipulation"
          >
            <div
              ref={magnetTargetRef}
              className={`will-change-transform ${
                isMagnetActive
                  ? 'transition-transform duration-150 ease-out'
                  : 'transition-transform duration-500 ease-[cubic-bezier(0.1,1.21,0.74,0.95)]'
              }`}
            >
              <button
                type="button"
                data-magnetic-custom="true"
                onClick={onEnterWorkspace}
                className="w-[200.219px] h-[58px] px-4 rounded-full bg-[#F7F04C] hover:bg-[#FCF65E] active:scale-[0.96] text-black border border-black/15 dark:border-black/40 shadow-[0_10px_28px_-8px_rgba(0,0,0,0.28)] dark:shadow-[0_10px_30px_-8px_rgba(247,240,76,0.3)] text-[18px] font-bold text-center tracking-[-0.015em] whitespace-nowrap cursor-pointer -rotate-3 hover:scale-[1.03] transition-[background-color,box-shadow,transform] duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black dark:focus-visible:outline-[#F7F04C]"
              >
                Enter The Library
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
