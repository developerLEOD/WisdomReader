import React from 'react';
import {
  BookOpen,
  CalendarRange,
  Compass,
  Feather,
  Languages,
  Loader2,
  LogIn,
  LogOut,
  Plus,
  Sparkles,
  User as UserIcon,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';

export type AppTab = 'library' | 'studio' | 'blc' | 'wisdom';

interface HeaderProps {
  activeTab: AppTab;
  onNavigate: (tab: AppTab) => void;
  onOpenImport: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onNavigate,
  onOpenImport,
}) => {
  const { isUrdu, toggleLanguage, t } = useLanguage();
  const { user, authReady, isSigningIn, signInWithGoogle, signOutUser } = useAuth();

  const navItems: Array<{
    id: AppTab;
    label: string;
    shortLabel: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'library', label: 'Library', shortLabel: 'Library', icon: Compass },
    { id: 'studio', label: 'Analysis', shortLabel: 'Studio', icon: Sparkles },
    { id: 'blc', label: 'BLC Planner', shortLabel: 'BLC', icon: CalendarRange },
    { id: 'wisdom', label: 'Wisdom Notes', shortLabel: 'Notes', icon: Feather },
  ];

  return (
    <>
      {/* Strict single-row 3-zone top bar (56px mobile, 64px desktop) */}
      <header className="no-print sticky top-0 z-40 h-14 md:h-16 bg-[#FBF7EE]/95 backdrop-blur-md border-b border-[#E2D4C3] px-3 sm:px-6 lg:px-8 flex items-center">
        <div className="max-w-7xl w-full mx-auto flex items-center justify-between gap-3">
          {/* Zone 1: Wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('library')}
            className="flex items-center gap-2 shrink-0 cursor-pointer min-h-[44px]"
          >
            <BookOpen className="w-5 h-5 text-[#8C5A2B] shrink-0" />
            <span className="font-serif-display font-bold text-lg sm:text-xl tracking-tight text-[#2A1E17] whitespace-nowrap">
              {t.brandTitle}
            </span>
          </button>

          {/* Zone 2: Desktop nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-sans-ui">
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
                      ? 'border-[#8C5A2B] text-[#2A1E17] font-semibold'
                      : 'border-transparent text-[#6B5B4D] hover:text-[#2A1E17]'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${active ? 'text-[#8C5A2B]' : 'text-[#8C7A6B]'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Language + Primary Action + Auth */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleLanguage}
              className={`min-h-[40px] px-2.5 rounded-lg border text-xs font-sans-ui font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                isUrdu
                  ? 'bg-[#2A1E17] text-[#FBF7EE] border-[#2A1E17]'
                  : 'bg-[#F4EDE2] text-[#2A1E17] border-[#D8C8B4] hover:bg-[#E8DDCB]'
              }`}
              title={isUrdu ? 'Switch to English content' : 'Switch to Urdu content'}
              aria-label="Toggle language"
            >
              <Languages className="w-3.5 h-3.5 shrink-0" />
              <span className="font-semibold">{isUrdu ? 'اردو' : 'EN'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenImport}
              className="min-h-[40px] px-3 sm:px-3.5 rounded-lg bg-[#2A1E17] hover:bg-[#3D2C22] text-[#FBF7EE] text-xs font-sans-ui font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4 text-[#D4A373] shrink-0" />
              <span className="hidden sm:inline">Add Book</span>
              <span className="sm:hidden">Book</span>
            </button>

            {authReady && (
              user ? (
                <button
                  type="button"
                  onClick={signOutUser}
                  title={`Signed in as ${user.email || user.displayName || 'User'} — click to sign out`}
                  className="min-h-[40px] min-w-[40px] px-2 rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] hover:bg-[#F4EDE2] text-[#2A1E17] text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  aria-label="Sign out"
                >
                  <UserIcon className="w-3.5 h-3.5 text-[#8C5A2B] shrink-0" />
                  <LogOut className="w-3.5 h-3.5 text-[#7A6B5D] shrink-0 hidden sm:inline" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={signInWithGoogle}
                  disabled={isSigningIn}
                  title="Sign in with Google to sync BLC plans and Wisdom Notes"
                  className="min-h-[40px] min-w-[40px] px-2 sm:px-3 rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] hover:bg-[#F4EDE2] text-[#2A1E17] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  aria-label="Sign in"
                >
                  {isSigningIn ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#8C5A2B]" />
                  ) : (
                    <LogIn className="w-3.5 h-3.5 text-[#8C5A2B]" />
                  )}
                  <span className="hidden lg:inline">Sign In</span>
                </button>
              )
            )}
          </div>
        </div>
      </header>

      {/* Clean fixed mobile bottom tab bar (56px, safe-area aware) */}
      <nav
        aria-label="Primary navigation"
        className="no-print md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#FBF7EE]/98 backdrop-blur-md border-t border-[#E2D4C3] grid grid-cols-4 pb-[env(safe-area-inset-bottom)]"
      >
        {navItems.map(item => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`min-h-[54px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-sans-ui transition-colors cursor-pointer ${
                active ? 'text-[#2A1E17] font-semibold' : 'text-[#7A6B5D]'
              }`}
            >
              <Icon className={`w-[18px] h-[18px] ${active ? 'text-[#8C5A2B]' : 'text-[#8C7A6B]'}`} />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
