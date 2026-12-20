import React, { useRef, useEffect } from 'react';
import { SubtitleErrorCode, SubtitleItem } from '../types';
import {
  AlertCircle,
  Clock,
  ExternalLink,
  FileText,
  Languages,
  Loader2,
  RefreshCw,
} from 'lucide-react';

interface SubtitleViewerProps {
  videoId: string;
  subtitles: SubtitleItem[];
  currentTime: number;
  loading: boolean;
  translating: boolean;
  translatingIds?: Set<number>;
  source?: 'youtube-transcript' | 'imported' | null;
  language?: string | null;
  onSeek: (time: number) => void;
  onWordClick: (word: string, sentence: string) => void;
  showEnglish: boolean;
  onToggleEnglish: () => void;
  onRetry: () => void;
  onOpenImport: () => void;
  onOpenSrtGuide: () => void;
  onTranslateMissing: () => void;
  onTranslateLine?: (item: SubtitleItem) => void;
  subtitleDelay?: number;
  onSubtitleDelayChange?: (nextDelay: number) => void;
  error?: string | null;
  errorCode?: SubtitleErrorCode | null;
}

export const SubtitleViewer: React.FC<SubtitleViewerProps> = ({
  videoId,
  subtitles,
  currentTime,
  loading,
  translating,
  translatingIds,
  source,
  language,
  onSeek,
  onWordClick,
  showEnglish,
  onToggleEnglish,
  onRetry,
  onOpenImport,
  onOpenSrtGuide,
  onTranslateMissing,
  onTranslateLine,
  subtitleDelay = 0,
  onSubtitleDelayChange,
  error,
  errorCode,
}) => {
  const activeRef = useRef<HTMLDivElement>(null);

  // VLC-style convention: positive delay shows subtitles later; negative shows them earlier.
  const effectiveTime = currentTime - subtitleDelay;
  const activeIndex = subtitles.findIndex(
    (sub) => effectiveTime >= sub.startTime && effectiveTime < sub.endTime
  );

  const adjustDelay = (delta: number) => {
    if (!onSubtitleDelayChange) return;
    const next = Math.max(-60, Math.min(60, Math.round((subtitleDelay + delta) * 10) / 10));
    onSubtitleDelayChange(Object.is(next, -0) ? 0 : next);
  };

  const formattedDelay = `${subtitleDelay > 0 ? '+' : ''}${subtitleDelay.toFixed(1)}s`;

  useEffect(() => {
    if (activeRef.current) {
      activeRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeIndex]);

  const formatTime = (seconds: number) => {
    const safe = Math.max(0, Math.floor(seconds));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const hasUntranslated = subtitles.some((s) => !s.english || !s.english.trim());

  const errorHeading =
    errorCode === 'BOT_BLOCKED'
      ? 'YouTube blocked automated server extraction'
      : errorCode === 'RATE_LIMITED'
        ? 'YouTube rate limit reached'
        : errorCode === 'UNAVAILABLE'
          ? 'Video unavailable'
          : 'Subtitles unavailable';

  return (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden">
      {/* Header controls */}
      <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Languages className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h3 className="font-semibold text-sm text-slate-900 dark:text-white truncate">
              Bilingual Subtitles
            </h3>
          </div>
          {subtitles.length > 0 && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {source === 'imported'
                ? 'Saved on server (imported)'
                : `Saved on server (youtube-transcript${language ? `, ${language}` : ''})`}
              <span aria-hidden="true"> · </span>
              <span className="tabular-nums">{subtitles.length} lines</span>
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {subtitles.length > 0 && hasUntranslated && (
            <button
              type="button"
              onClick={onTranslateMissing}
              disabled={translating}
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
            >
              {translating && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>{translating ? 'Translating' : 'Translate All'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleEnglish}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              showEnglish
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            {showEnglish ? 'FR + EN' : 'FR Only'}
          </button>
        </div>
      </div>

      {/* Subtitle timing sync bar */}
      {subtitles.length > 0 && onSubtitleDelayChange && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/30">
          <div
            className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400"
            title="Use − to show subtitles earlier or + to delay subtitles later to match the dialogue"
          >
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span className="font-medium text-slate-600 dark:text-slate-300">Sync</span>
            {subtitleDelay !== 0 && (
              <span className="text-indigo-600 dark:text-indigo-400 font-medium whitespace-nowrap">
                {Math.abs(subtitleDelay).toFixed(1)}s {subtitleDelay > 0 ? 'later' : 'earlier'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {[-5, -1, -0.5].map((step) => (
              <button
                key={step}
                type="button"
                onClick={() => adjustDelay(step)}
                title={`Show subtitles ${Math.abs(step)}s earlier`}
                className="px-1.5 py-1 text-[11px] font-mono tabular-nums font-medium rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
              >
                {step}s
              </button>
            ))}

            <button
              type="button"
              onClick={() => onSubtitleDelayChange(0)}
              disabled={subtitleDelay === 0}
              title={subtitleDelay === 0 ? 'Subtitles aligned with video' : 'Reset sync offset to 0.0s'}
              className={`min-w-[46px] px-1.5 py-1 text-[11px] font-mono tabular-nums font-semibold rounded-md transition-colors ${
                subtitleDelay !== 0
                  ? 'bg-indigo-600 text-white hover:bg-indigo-500 cursor-pointer'
                  : 'bg-slate-100 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 cursor-default'
              }`}
            >
              {formattedDelay}
            </button>

            {[0.5, 1, 5].map((step) => (
              <button
                key={step}
                type="button"
                onClick={() => adjustDelay(step)}
                title={`Delay subtitles ${step}s later`}
                className="px-1.5 py-1 text-[11px] font-mono tabular-nums font-medium rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
              >
                +{step}s
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Subtitles scrollable list */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-full min-h-[240px] text-center text-slate-500 dark:text-slate-400 gap-2">
            <Loader2 className="w-7 h-7 animate-spin text-indigo-500" />
            <p className="text-sm font-medium">Fetching captions via youtube-transcript...</p>
            <p className="text-xs text-slate-400">No AI fallback is used for subtitle extraction.</p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center h-full min-h-[280px] text-center p-5 gap-4">
            <div className="w-11 h-11 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <AlertCircle className="w-6 h-6" />
            </div>

            <div className="space-y-1.5 max-w-sm">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">{errorHeading}</h4>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{error}</p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onRetry}
                className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>

              <button
                type="button"
                onClick={onOpenImport}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Import Transcript / SRT</span>
              </button>

              <a
                href={`https://www.youtube.com/watch?v=${videoId}`}
                target="_blank"
                rel="noreferrer"
                className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open on YouTube</span>
              </a>
            </div>

            <button
              type="button"
              onClick={onOpenSrtGuide}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 underline underline-offset-2 hover:text-indigo-500 dark:hover:text-indigo-300 transition-colors"
            >
              How to manually add SRT subtitles
            </button>
          </div>
        ) : subtitles.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full min-h-[240px] text-center text-slate-400 gap-2">
            <p className="text-sm font-medium">No subtitles loaded yet.</p>
          </div>
        ) : (
          subtitles.map((sub, index) => {
            const isActive = index === activeIndex;
            const words = sub.french.split(/\s+/).filter(Boolean);

            return (
              <div
                key={sub.id}
                ref={isActive ? activeRef : null}
                onClick={() => onSeek(Math.max(0, sub.startTime + subtitleDelay))}
                className={`p-3.5 rounded-xl cursor-pointer transition-colors border ${
                  isActive
                    ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-400 dark:border-indigo-500/60'
                    : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[11px] font-mono tabular-nums font-medium text-indigo-600 dark:text-indigo-400">
                    {formatTime(sub.startTime)}
                  </span>

                  {!sub.english && onTranslateLine && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onTranslateLine(sub);
                      }}
                      disabled={Boolean(translatingIds?.has(sub.id)) || translating}
                      className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      {translatingIds?.has(sub.id) && <Loader2 className="w-3 h-3 animate-spin" />}
                      <span>{translatingIds?.has(sub.id) ? 'Translating...' : 'Translate'}</span>
                    </button>
                  )}
                </div>

                <p className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 leading-relaxed flex flex-wrap gap-x-1.5">
                  {words.map((w, wIdx) => {
                    const cleanWord = w.replace(/^[,.;:?!«»"'()[\]]+|[,.;:?!«»"'()[\]]+$/g, '');
                    return (
                      <span
                        key={wIdx}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (cleanWord) onWordClick(cleanWord, sub.french);
                        }}
                        className="hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline cursor-pointer transition-colors"
                        title="Click for definition and pronunciation"
                      >
                        {w}
                      </span>
                    );
                  })}
                </p>

                {showEnglish && sub.english && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                    {sub.english}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
