import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarRange,
  Feather,
  Languages,
  Loader2,
  LogIn,
  LogOut,
  PenTool,
  Plus,
  SlidersHorizontal,
  User as UserIcon,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';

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
  const { isUrdu, toggleLanguage, t, reducedMotion, toggleReducedMotion } = useLanguage();
  const { user, authReady, isSigningIn, signInWithGoogle, signOutUser } = useAuth();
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
      {/* Minimal Fixed Top Bar (Pure Black & White) */}
      <header className="no-print fixed top-0 inset-x-0 z-40 h-14 md:h-16 bg-white/95 backdrop-blur-md border-b border-neutral-200 px-4 sm:px-6 lg:px-8 flex items-center">
        <div className="max-w-7xl w-full mx-auto flex items-center justify-between gap-3">
          {/* Left: Brand */}
          <button
            type="button"
            onClick={() => (onNavigateHero ? onNavigateHero() : onNavigate('library'))}
            className="text-start leading-none shrink-0 cursor-pointer min-h-[44px] flex flex-col justify-center"
          >
            <span className="font-bold text-base sm:text-lg tracking-[-0.03em] text-black block whitespace-nowrap">
              {t.brandTitle}
            </span>
            <span className="hidden lg:block text-[10px] text-neutral-500 mt-0.5">
              By The Wisdom Lounge
            </span>
          </button>

          {/* Center: Open Book Title / Desktop Horizontal Nav */}
          <div className="flex items-center gap-6 min-w-0">
            <span
              className="md:hidden font-semibold text-sm text-black truncate max-w-[140px]"
              title={centerContextLabel}
            >
              {centerContextLabel}
            </span>

            <div className="hidden md:flex items-center gap-6 min-w-0">
              {selectedBookTitle && activeTab !== 'library' && (
                <span
                  className="hidden xl:inline-block font-semibold text-xs text-black truncate max-w-[200px] border-e border-neutral-200 pe-5"
                  title={selectedBookTitle}
                >
                  {selectedBookTitle}
                </span>
              )}

              <nav aria-label="Workspace modules" className="flex items-center gap-5 text-sm">
                {navItems.map(item => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onNavigate(item.id)}
                      className={`min-h-[44px] inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'border-black text-black font-semibold'
                          : 'border-transparent text-neutral-500 hover:text-black'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          </div>

          {/* Right: Language Toggle, Add Book CTA & Account Popover */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleLanguage}
              className={`min-h-[44px] px-2.5 sm:px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                isUrdu
                  ? 'bg-black text-white border-black'
                  : 'bg-white text-black border-neutral-300 hover:border-black'
              }`}
              title={isUrdu ? 'Switch to English (LTR)' : 'Switch to Urdu (RTL)'}
              aria-label="Toggle English or Urdu"
            >
              <Languages className="w-4 h-4 shrink-0" />
              <span>{isUrdu ? 'اردو' : 'EN'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenImport}
              className="min-h-[44px] px-3 sm:px-4 rounded-lg bg-black hover:bg-neutral-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Add Book</span>
              <span className="sm:hidden">Book</span>
            </button>

            <div className="relative" ref={menuRef}>
              {authReady && (
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen(v => !v)}
                  aria-expanded={accountMenuOpen}
                  aria-label="Account and settings"
                  className="min-h-[44px] min-w-[44px] px-2.5 sm:px-3 rounded-lg border border-neutral-300 bg-white hover:border-black text-black text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {isSigningIn ? (
                    <Loader2 className="w-4 h-4 animate-spin text-black" />
                  ) : (
                    <UserIcon className="w-4 h-4 text-black shrink-0" />
                  )}
                  <span className="hidden lg:inline max-w-[96px] truncate">
                    {user ? user.displayName?.split(' ')[0] || 'Account' : 'Account'}
                  </span>
                </button>
              )}

              {accountMenuOpen && (
                <div className="absolute end-0 mt-2 w-60 rounded-xl border border-neutral-200 bg-white shadow-lg p-2 space-y-1 z-50 text-xs">
                  {user ? (
                    <div className="px-2.5 py-2 border-b border-neutral-200">
                      <p className="font-semibold text-black truncate">
                        {user.displayName || 'Wisdom Reader'}
                      </p>
                      <p className="text-[11px] text-neutral-500 truncate">{user.email}</p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        void signInWithGoogle();
                      }}
                      disabled={isSigningIn}
                      className="w-full min-h-[44px] px-3 rounded-lg bg-black hover:bg-neutral-800 text-white font-semibold flex items-center gap-2 cursor-pointer"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>Sign In with Google</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={toggleReducedMotion}
                    className="w-full min-h-[44px] px-3 rounded-lg hover:bg-neutral-100 text-black font-medium flex items-center justify-between cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <SlidersHorizontal className="w-4 h-4 text-black" />
                      <span>Reduced Motion</span>
                    </span>
                    <span className="text-[11px] font-semibold text-neutral-600">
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
                      className="w-full min-h-[44px] px-3 rounded-lg hover:bg-neutral-100 text-black font-medium flex items-center gap-2 cursor-pointer border-t border-neutral-200 pt-1"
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
      <div className="no-print h-14 md:h-16" aria-hidden="true" />

      {/* Minimal Fixed Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Primary mobile navigation"
        className="no-print md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/98 backdrop-blur-md border-t border-neutral-200 grid grid-cols-4 pb-[env(safe-area-inset-bottom)]"
      >
        {navItems.map(item => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`min-h-[52px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors cursor-pointer ${
                active ? 'text-black font-semibold' : 'text-neutral-500'
              }`}
            >
              <Icon className={`w-5 h-5 ${active ? 'text-black' : 'text-neutral-500'}`} />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
