import React from 'react';

interface LandingPageProps {
  onEnterWorkspace: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onEnterWorkspace }) => {
  return (
    <div dir="ltr" className="min-h-screen bg-white text-black font-sans-ui flex flex-col">
      {/* Minimal Top Bar matching reference */}
      <header className="w-full px-5 sm:px-8 pt-5 pb-3 flex items-center justify-between gap-4">
        <div className="leading-none">
          <span className="block text-xl sm:text-[26px] font-bold tracking-[-0.04em] text-black">
            Wisdom Reader
          </span>
          <span className="block text-xs sm:text-[13px] font-normal tracking-[-0.01em] text-black mt-1">
            By The Wisdom Lounge
          </span>
        </div>

        <button
          type="button"
          onClick={onEnterWorkspace}
          className="min-h-[44px] px-4 sm:px-5 py-2.5 rounded-lg bg-black hover:bg-neutral-800 text-white text-sm sm:text-base font-medium tracking-[-0.01em] transition-colors whitespace-nowrap cursor-pointer"
        >
          Enter The Library
        </button>
      </header>

      {/* Pure Minimal Centered Typography Hero matching reference */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-8 pb-12">
        <h1 className="text-center font-black uppercase text-black tracking-[-0.055em] leading-[0.84] select-none text-[13vw] sm:text-[11.8vw] lg:text-[11vw] xl:text-[148px]">
          <span className="block">WISDOMFUL</span>
          <span className="block">READINGS</span>
        </h1>
      </main>
    </div>
  );
};
