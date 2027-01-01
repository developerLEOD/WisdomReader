import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarRange,
  Feather,
  Loader2,
  LogIn,
  LogOut,
  Moon,
  PenTool,
  Plus,
  SlidersHorizontal,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import wisdomReaderLogo from '../assets/wisdom-reader-logo.png';

export type AppTab = 'library' | 'studio' | 'blc' | 'wisdom';

interface HeaderProps {
  activeTab: AppTab;
  onNavigate: (tab: AppTab) => void;
  onNavigateHero?: () => void;
  onOpenImport: () => void;
  selectedBookTitle?: string;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onNavigate,
  onNavigateHero,
  onOpenImport,
  selectedBookTitle,
}) => {
  const { t, reducedMotion, toggleReducedMotion } = useLanguage();
  const { user, authReady, isSigningIn, signInWithGoogle, signOutUser } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    if (accountMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [accountMenuOpen]);

  const navItems: Array<{
    id: AppTab;
    label: string;
    shortLabel: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'library', label: 'Library', shortLabel: 'Library', icon: BookOpen },
    { id: 'studio', label: 'Analysis', shortLabel: 'Analysis', icon: PenTool },
    { id: 'blc', label: 'Planner', shortLabel: 'Planner', icon: CalendarRange },
    { id: 'wisdom', label: 'Notes', shortLabel: 'Notes', icon: Feather },
  ];

  const centerContextLabel =
    activeTab === 'library'
      ? 'Library'
      : selectedBookTitle ||
        (activeTab === 'studio'
          ? 'Analysis'
          : activeTab === 'blc'
          ? 'Planner'
          : 'Notes');

  return (
    <>
      {/* Fixed Top Bar (Classic bar on mobile; Transparent floating layout on PC with only nav in a pill) */}
      <header className="no-print fixed top-0 inset-x-0 z-40 h-14 md:h-[72px] bg-white/95 dark:bg-black/95 md:bg-transparent md:dark:bg-transparent backdrop-blur-xl md:backdrop-blur-none border-b border-black dark:border-white/25 md:border-b-0 md:pointer-events-none px-3 sm:px-6 lg:px-8 flex items-center transition-colors duration-200">
        <div className="max-w-7xl w-full mx-auto flex items-center justify-between gap-2 sm:gap-3 min-w-0">
          {/* Left: Brand */}
          <button
            type="button"
            onClick={() => (onNavigateHero ? onNavigateHero() : onNavigate('library'))}
            className="pointer-events-auto text-start leading-none shrink-0 cursor-pointer min-h-[44px] flex items-center gap-2 sm:gap-2.5"
            aria-label={`${t.brandTitle} — Go to home`}
          >
            <span className="inline-flex items-center justify-center shrink-0 dark:bg-white dark:rounded-md dark:px-1.5 dark:py-1 transition-colors">
              <img
                src={wisdomReaderLogo}
                alt="Wisdom Reader logo"
                className="h-6 sm:h-7 w-auto object-contain select-none"
                draggable={false}
              />
            </span>
            <span className="flex flex-col justify-center leading-none">
              <span className="hidden min-[400px]:block font-bold text-[15px] sm:text-lg tracking-[-0.03em] text-black dark:text-white whitespace-nowrap">
                {t.brandTitle}
              </span>
              <span className="hidden lg:block text-[10px] text-neutral-500 dark:text-neutral-400 -mt-[5px]">
                By The Wisdom Lounge
              </span>
            </span>
          </button>

          {/* Center: Open Book Title (tablet) / PC Floating Nav Pill */}
          <div className="flex items-center justify-center gap-4 min-w-0 md:pointer-events-auto">
            <span
              className="hidden sm:inline-block md:hidden font-semibold text-sm text-black dark:text-white truncate max-w-[160px]"
              title={centerContextLabel}
            >
              {centerContextLabel}
            </span>

            <div className="hidden md:flex items-center justify-center min-w-0">
              <nav
                aria-label="Workspace modules"
                className="rounded-full bg-white/92 dark:bg-black/92 backdrop-blur-xl border border-black/20 dark:border-white/25 shadow-[0_14px_34px_-12px_rgba(0,0,0,0.22)] dark:shadow-[0_14px_34px_-12px_rgba(247,240,76,0.16)] p-1.5"
              >
                <div className="relative grid grid-cols-4">
                  {/* Sliding Yellow Highlighter Pill */}
                  <span
                    aria-hidden="true"
                    style={{
                      width: '25%',
                      transform: `translate3d(${
                        Math.max(0, navItems.findIndex(i => i.id === activeTab)) * 100
                      }%, 0, 0)`,
                      transition: reducedMotion
                        ? 'none'
                        : 'transform 520ms cubic-bezier(0.1, 1.21, 0.74, 0.95)',
                    }}
                    className="pointer-events-none absolute inset-y-0 start-0 rounded-full bg-[#F7F04C] shadow-xs will-change-transform"
                  />

                  {navItems.map(item => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onNavigate(item.id)}
                        className={`relative z-10 min-h-[38px] px-3 lg:px-3.5 rounded-full inline-flex items-center justify-center gap-1.5 text-xs transition-colors duration-300 whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'text-black font-bold'
                            : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white font-medium'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </nav>
            </div>
          </div>

          {/* Right: Theme Toggle, Add Book CTA & Account Popover */}
          <div className="pointer-events-auto flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              className="min-h-[40px] min-w-[40px] sm:min-h-[44px] sm:min-w-[44px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black hover:border-black dark:hover:border-white text-black dark:text-white inline-flex items-center justify-center cursor-pointer transition-colors"
              title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {isDark ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
            </button>

            <button
              type="button"
              onClick={onOpenImport}
              aria-label="Add Book"
              className="min-h-[40px] min-w-[40px] sm:min-h-[44px] sm:px-4 rounded-lg bg-[#F7F04C] hover:bg-[#FCF65E] text-black border border-black dark:border-[#F7F04C] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Add Book</span>
            </button>

            <div className="relative" ref={menuRef}>
              {authReady && (
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen(v => !v)}
                  aria-expanded={accountMenuOpen}
                  aria-label="Account and settings"
                  className="min-h-[40px] min-w-[40px] sm:min-h-[44px] sm:min-w-[44px] px-2 sm:px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black hover:border-black dark:hover:border-white text-black dark:text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {isSigningIn ? (
                    <Loader2 className="w-4 h-4 animate-spin text-black dark:text-white" />
                  ) : (
                    <UserIcon className="w-4 h-4 text-black dark:text-white shrink-0" />
                  )}
                  <span className="hidden lg:inline max-w-[96px] truncate">
                    {user ? user.displayName?.split(' ')[0] || 'Account' : 'Account'}
                  </span>
                </button>
              )}

              {accountMenuOpen && (
                <div className="absolute end-0 mt-2 w-60 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 shadow-lg p-2 space-y-1 z-50 text-xs">
                  {user ? (
                    <div className="px-2.5 py-2 border-b border-neutral-200 dark:border-neutral-800">
                      <p className="font-semibold text-black dark:text-white truncate">
                        {user.displayName || 'Wisdom Reader'}
                      </p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">{user.email}</p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        void signInWithGoogle();
                      }}
                      disabled={isSigningIn}
                      className="w-full min-h-[44px] px-3 rounded-lg bg-[#F7F04C] hover:bg-[#FCF65E] text-black border border-black font-semibold flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>Sign In with Google</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="w-full min-h-[44px] px-3 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 text-black dark:text-white font-medium flex items-center justify-between cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      {isDark ? <Sun className="w-4 h-4 text-black dark:text-white" /> : <Moon className="w-4 h-4 text-black dark:text-white" />}
                      <span>Appearance</span>
                    </span>
                    <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
                      {isDark ? 'Dark' : 'Light'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={toggleReducedMotion}
                    className="w-full min-h-[44px] px-3 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 text-black dark:text-white font-medium flex items-center justify-between cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <SlidersHorizontal className="w-4 h-4 text-black dark:text-white" />
                      <span>Reduced Motion</span>
                    </span>
                    <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
                      {reducedMotion ? 'On' : 'Off'}
                    </span>
                  </button>

                  {user && (
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        void signOutUser();
                      }}
                      className="w-full min-h-[44px] px-3 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 text-black dark:text-white font-medium flex items-center gap-2 cursor-pointer border-t border-neutral-200 dark:border-neutral-800 pt-1"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Sign Out</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Fixed Header Spacer */}
      <div className="no-print h-14 md:h-[72px]" aria-hidden="true" />

      {/* Floating Mobile Bottom Navigation Pill */}
      <div className="no-print md:hidden fixed bottom-[max(12px,env(safe-area-inset-bottom))] inset-x-0 z-40 px-3 flex justify-center pointer-events-none">
        <nav
          aria-label="Primary mobile navigation"
          className="pointer-events-auto w-full max-w-[360px] rounded-full bg-white/92 dark:bg-black/92 backdrop-blur-xl border border-black/20 dark:border-white/25 shadow-[0_14px_34px_-10px_rgba(0,0,0,0.3)] dark:shadow-[0_14px_34px_-10px_rgba(247,240,76,0.18)] p-1.5"
        >
          <div className="relative grid grid-cols-4">
            {/* Sliding Yellow Highlighter Pill */}
            <span
              aria-hidden="true"
              style={{
                width: '25%',
                transform: `translate3d(${
                  Math.max(0, navItems.findIndex(i => i.id === activeTab)) * 100
                }%, 0, 0)`,
                transition: reducedMotion
                  ? 'none'
                  : 'transform 520ms cubic-bezier(0.1, 1.21, 0.74, 0.95)',
              }}
              className="pointer-events-none absolute inset-y-0 start-0 rounded-full bg-[#F7F04C] shadow-xs will-change-transform"
            />

            {navItems.map(item => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`relative z-10 min-h-[44px] min-w-[44px] rounded-full flex flex-col items-center justify-center gap-0.5 text-[10px] transition-colors duration-300 cursor-pointer ${
                    active
                      ? 'text-black font-bold'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white font-medium'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </>
  );
};
