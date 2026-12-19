import React from 'react';
import { Film, BookOpen, Moon, Sun, Sparkles } from 'lucide-react';

interface NavbarProps {
  onOpenSearch: () => void;
  onOpenVocabulary: () => void;
  savedCount: number;
  isDark: boolean;
  onToggleTheme: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  onOpenSearch,
  onOpenVocabulary,
  savedCount,
  isDark,
  onToggleTheme
}) => {
  return (
    <header className="flex items-center justify-between gap-8 px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md sticky top-0 z-40 transition-colors">
      {/* Zone 1: Single text element wordmark */}
      <a href="#top" className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center text-white">
          <Film className="w-4 h-4" />
        </span>
        <span>CinéFrançais</span>
      </a>

      {/* Zone 2: Clean single-line text navigation links */}
      <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
        <button type="button" onClick={onOpenSearch} className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
          Explore Videos
        </button>
        <a href="#featured" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
          Curated Channels
        </a>
        <button type="button" onClick={onOpenVocabulary} className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
          Vocabulary Deck
        </button>
      </nav>

      {/* Zone 3: Primary action & controls */}
      <div className="flex items-center gap-3 shrink-0">
        <button
          onClick={onOpenVocabulary}
          className="relative px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors flex items-center gap-2"
        >
          <BookOpen className="w-4 h-4 text-indigo-500" />
          <span className="hidden sm:inline">Vocab</span>
          {savedCount > 0 && (
            <span className="w-5 h-5 bg-indigo-600 text-white rounded-full text-[10px] font-bold flex items-center justify-center">
              {savedCount}
            </span>
          )}
        </button>

        <button
          onClick={onToggleTheme}
          aria-label="Toggle theme"
          className="p-2 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
        >
          {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-600" />}
        </button>

        <button
          onClick={onOpenSearch}
          className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-500 transition-colors shadow-sm shadow-indigo-600/30 flex items-center gap-1.5 whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Find Video</span>
        </button>
      </div>
    </header>
  );
};
