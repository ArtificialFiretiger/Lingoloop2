import React, { useCallback, useEffect, useState } from 'react';
import {
  SubtitleErrorCode,
  SubtitleItem,
  Video,
  VocabularyItem,
  WordLookupResult,
} from './types';
import { Navbar } from './components/Navbar';
import { VideoPlayer } from './components/VideoPlayer';
import { SubtitleViewer } from './components/SubtitleViewer';
import { WordLookupModal } from './components/WordLookupModal';
import { VocabularyDeck } from './components/VocabularyDeck';
import { QuizModal } from './components/QuizModal';
import { VideoSearchModal } from './components/VideoSearchModal';
import { SrtGuideModal } from './components/SrtGuideModal';
import { Award, FileText, Play, Search } from 'lucide-react';

// Real, oEmbed-verified French YouTube videos with Subtitles/CC enabled on YouTube
const DEFAULT_VIDEOS: Video[] = [
  {
    id: 'BC6Wa27VVz0',
    title: 'Comment apprendre le français dans le bon ordre ?',
    channel: 'innerFrench',
    duration: '13:41',
    level: 'Intermédiaire',
    thumbnail: 'https://i.ytimg.com/vi/BC6Wa27VVz0/hqdefault.jpg',
    description: 'Clear, natural French spoken at an accessible pace with YouTube closed captions.',
    tags: ['Méthode', 'innerFrench', 'CC'],
    hasCaptions: true,
  },
  {
    id: 'WUKQ1RBt2_I',
    title: '12 Expressions de TOUS LES JOURS - Le VRAI français utilisé au Quotidien.',
    channel: 'Français avec Pierre',
    duration: '13:01',
    level: 'Tous niveaux',
    thumbnail: 'https://i.ytimg.com/vi/WUKQ1RBt2_I/hqdefault.jpg',
    description: 'Everyday spoken French expressions explained clearly with captions.',
    tags: ['Expressions', 'Vocabulaire', 'CC'],
    hasCaptions: true,
  },
  {
    id: '1hxeVSy8wlM',
    title: 'Pourquoi les Français ne sont jamais "excités"',
    channel: 'innerFrench',
    duration: '7:55',
    level: 'Intermédiaire',
    thumbnail: 'https://i.ytimg.com/vi/1hxeVSy8wlM/hqdefault.jpg',
    description: 'Cultural nuance and false friends in French with full closed captions.',
    tags: ['Culture', 'Nuances', 'CC'],
    hasCaptions: true,
  },
  {
    id: 'Yi4HfzgnlVY',
    title: '15 Minutes of Casual French Chat | Real-Life French Listening Practice',
    channel: 'Piece of French',
    duration: '15:26',
    level: 'Débutant',
    thumbnail: 'https://i.ytimg.com/vi/Yi4HfzgnlVY/hqdefault.jpg',
    description: 'Relaxed everyday French vlog ideal for listening practice with subtitles.',
    tags: ['Vlog', 'Listening', 'CC'],
    hasCaptions: true,
  },
];

const VOCAB_STORAGE_KEY = 'cinefrancais_vocab_v1';
const THEME_STORAGE_KEY = 'cinefrancais_theme_v1';

const INITIAL_VOCAB: VocabularyItem[] = [
  {
    id: 'seed-1',
    word: 'quotidien',
    lemma: 'quotidien',
    ipa: '/kɔ.ti.djɛ̃/',
    partOfSpeech: 'adjective / noun',
    definition: 'Daily, everyday; daily life.',
    exampleSentence: 'C’est une expression qu’on utilise au quotidien.',
    nuance: 'Often used as "au quotidien" meaning "in everyday life".',
    addedAt: new Date().toISOString(),
    mastered: false,
  },
];

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });

  const [currentVideo, setCurrentVideo] = useState<Video>(DEFAULT_VIDEOS[0]);
  const [subtitles, setSubtitles] = useState<SubtitleItem[]>([]);
  const [subtitleSource, setSubtitleSource] = useState<'youtube-transcript' | 'imported' | null>(null);
  const [subtitleLang, setSubtitleLang] = useState<string | null>(null);
  const [subtitlesLoading, setSubtitlesLoading] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [subtitleError, setSubtitleError] = useState<string | null>(null);
  const [subtitleErrorCode, setSubtitleErrorCode] = useState<SubtitleErrorCode | null>(null);
  const [summary, setSummary] = useState('');
  const [fetchTrigger, setFetchTrigger] = useState(0);

  const [currentTime, setCurrentTime] = useState(0);
  const [seekRequest, setSeekRequest] = useState<{ time: number; nonce: number } | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [isLooping, setIsLooping] = useState(false);
  const [showEnglish, setShowEnglish] = useState(true);

  // Modals
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [searchInitialTab, setSearchInitialTab] = useState<'search' | 'paste'>('search');
  const [srtGuideOpen, setSrtGuideOpen] = useState(false);
  const [vocabModalOpen, setVocabModalOpen] = useState(false);
  const [quizModalOpen, setQuizModalOpen] = useState(false);
  const [activeWordLookup, setActiveWordLookup] = useState<{ word: string; sentence: string } | null>(
    null
  );

  const [vocabulary, setVocabulary] = useState<VocabularyItem[]>(() => {
    try {
      const saved = localStorage.getItem(VOCAB_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore corrupted storage
    }
    return INITIAL_VOCAB;
  });

  useEffect(() => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(VOCAB_STORAGE_KEY, JSON.stringify(vocabulary));
    } catch {
      // ignore storage errors
    }
  }, [vocabulary]);

  // Fetch subtitles strictly via youtube-transcript whenever currentVideo changes or user retries
  useEffect(() => {
    const controller = new AbortController();
    let isMounted = true;

    async function fetchSubtitles() {
      setSubtitlesLoading(true);
      setSubtitleError(null);
      setSubtitleErrorCode(null);
      setSubtitles([]);
      setSubtitleSource(null);
      setSubtitleLang(null);
      setSummary(currentVideo.description);
      setCurrentTime(0);

      try {
        const res = await fetch('/api/videos/subtitles', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ videoId: currentVideo.id }),
          signal: controller.signal,
        });
        const data = await res.json();

        if (!isMounted) return;

        if (!res.ok) {
          setSubtitleError(data.error || 'Subtitles are unavailable via youtube-transcript.');
          setSubtitleErrorCode((data.errorCode as SubtitleErrorCode) || 'DISABLED');
          return;
        }

        setSubtitles(Array.isArray(data.subtitles) ? data.subtitles : []);
        setSubtitleSource(data.source || 'youtube-transcript');
        setSubtitleLang(data.language || 'fr');
        setSummary(data.summary || currentVideo.description);
      } catch (err: any) {
        if (err?.name === 'AbortError' || !isMounted) return;
        setSubtitleError(err?.message || 'Unable to reach subtitle extraction service.');
        setSubtitleErrorCode('NETWORK');
      } finally {
        if (isMounted) {
          setSubtitlesLoading(false);
        }
      }
    }

    fetchSubtitles();
    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [currentVideo, fetchTrigger]);

  const handleTimeUpdate = useCallback(
    (time: number) => {
      if (isLooping && subtitles.length > 0) {
        const activeSub = subtitles.find((s) => currentTime >= s.startTime && currentTime < s.endTime);
        if (activeSub && time >= activeSub.endTime) {
          setCurrentTime(activeSub.startTime);
          setSeekRequest({ time: activeSub.startTime, nonce: Date.now() });
          return;
        }
      }
      setCurrentTime(time);
    },
    [isLooping, subtitles, currentTime]
  );

  const handleSeek = useCallback((time: number) => {
    setCurrentTime(time);
    setSeekRequest({ time, nonce: Date.now() });
  }, []);

  const handleTranslateMissing = async () => {
    const missing = subtitles.filter((s) => !s.english || !s.english.trim()).slice(0, 60);
    if (missing.length === 0) return;

    setTranslating(true);
    try {
      const res = await fetch('/api/ai/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines: missing.map((m) => m.french) }),
      });
      if (!res.ok) return;
      const data = await res.json();
      const translations: string[] = Array.isArray(data.translations) ? data.translations : [];
      const translationMap = new Map<number, string>();
      missing.forEach((m, i) => {
        if (translations[i]) translationMap.set(m.id, translations[i]);
      });
      setSubtitles((prev) =>
        prev.map((s) => (translationMap.has(s.id) ? { ...s, english: translationMap.get(s.id)! } : s))
      );
      if (data.summary) setSummary(data.summary);
    } finally {
      setTranslating(false);
    }
  };

  const handleSaveVocabulary = (item: WordLookupResult) => {
    if (vocabulary.some((v) => v.word.toLowerCase() === item.word.toLowerCase())) return;
    const newItem: VocabularyItem = {
      ...item,
      id: Date.now().toString(),
      addedAt: new Date().toISOString(),
      mastered: false,
    };
    setVocabulary((prev) => [newItem, ...prev]);
  };

  const handleRemoveVocabulary = (id: string) => {
    setVocabulary((prev) => prev.filter((v) => v.id !== id));
  };

  const handleToggleMastered = (id: string) => {
    setVocabulary((prev) => prev.map((v) => (v.id === id ? { ...v, mastered: !v.mastered } : v)));
  };

  const handleCustomTranscript = (customSubs: SubtitleItem[], customSummary: string) => {
    setSubtitles(customSubs);
    setSubtitleSource('imported');
    setSubtitleLang('fr');
    setSummary(customSummary);
    setSubtitleError(null);
    setSubtitleErrorCode(null);
    setCurrentTime(0);
  };

  const openSearchModal = (tab: 'search' | 'paste' = 'search') => {
    setSearchInitialTab(tab);
    setSearchModalOpen(true);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors">
      <Navbar
        onOpenSearch={() => openSearchModal('search')}
        onOpenVocabulary={() => setVocabModalOpen(true)}
        savedCount={vocabulary.length}
        isDark={isDark}
        onToggleTheme={() => setIsDark(!isDark)}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: YouTube Player & Metadata */}
          <div className="lg:col-span-7 space-y-5">
            <VideoPlayer
              videoId={currentVideo.id}
              seekRequest={seekRequest}
              onTimeUpdate={handleTimeUpdate}
              playbackRate={playbackRate}
              onSpeedChange={setPlaybackRate}
              isLooping={isLooping}
              onToggleLoop={() => setIsLooping(!isLooping)}
            />

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-3">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                  {currentVideo.level}
                </span>
                <span aria-hidden="true">·</span>
                <span>{currentVideo.channel}</span>
                {currentVideo.duration !== '—' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{currentVideo.duration}</span>
                  </>
                )}
              </div>

              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white leading-snug">
                {currentVideo.title}
              </h1>

              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {summary || currentVideo.description}
              </p>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => openSearchModal('paste')}
                    className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Import SRT / JSON3</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSrtGuideOpen(true)}
                    className="text-xs font-medium text-indigo-600 dark:text-indigo-400 underline underline-offset-2 hover:text-indigo-500 dark:hover:text-indigo-300 transition-colors whitespace-nowrap"
                  >
                    How to add SRT / JSON3?
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setQuizModalOpen(true)}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Award className="w-4 h-4" />
                  <span>Comprehension Quiz</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right: Bilingual Subtitle Runner */}
          <div className="lg:col-span-5 h-[560px] lg:h-[620px] flex flex-col">
            <SubtitleViewer
              videoId={currentVideo.id}
              subtitles={subtitles}
              currentTime={currentTime}
              loading={subtitlesLoading}
              translating={translating}
              source={subtitleSource}
              language={subtitleLang}
              onSeek={handleSeek}
              onWordClick={(word, sentence) => setActiveWordLookup({ word, sentence })}
              showEnglish={showEnglish}
              onToggleEnglish={() => setShowEnglish(!showEnglish)}
              onRetry={() => setFetchTrigger((n) => n + 1)}
              onOpenImport={() => openSearchModal('paste')}
              onOpenSrtGuide={() => setSrtGuideOpen(true)}
              onTranslateMissing={handleTranslateMissing}
              error={subtitleError}
              errorCode={subtitleErrorCode}
            />
          </div>
        </div>

        {/* Curated Feed Section */}
        <section id="featured" className="pt-8 border-t border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                Verified French YouTube Channels (CC)
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Real, embeddable YouTube videos with closed captions enabled.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openSearchModal('search')}
              className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Search className="w-4 h-4" />
              <span>Search YouTube or Paste URL</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {DEFAULT_VIDEOS.map((video) => {
              const isSelected = currentVideo.id === video.id;
              return (
                <button
                  type="button"
                  key={video.id}
                  onClick={() => setCurrentVideo(video)}
                  className={`text-left group cursor-pointer rounded-2xl bg-white dark:bg-slate-900 border overflow-hidden transition-all ${
                    isSelected
                      ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                      : 'border-slate-200 dark:border-slate-800 hover:border-indigo-400/60'
                  }`}
                >
                  <div className="relative aspect-video overflow-hidden bg-slate-900">
                    <img
                      src={video.thumbnail}
                      alt={video.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-3">
                      <span className="px-2.5 py-1 bg-indigo-600 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5">
                        <Play className="w-3 h-3" /> Watch
                      </span>
                    </div>
                  </div>
                  <div className="p-4 space-y-1.5">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      <span>{video.channel}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono tabular-nums">{video.duration}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="text-indigo-600 dark:text-indigo-400 font-medium">CC</span>
                    </p>
                    <h3 className="font-semibold text-sm text-slate-900 dark:text-white line-clamp-2 leading-snug">
                      {video.title}
                    </h3>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </main>

      {/* Modals */}
      {searchModalOpen && (
        <VideoSearchModal
          initialTab={searchInitialTab}
          onClose={() => setSearchModalOpen(false)}
          onSelectVideo={setCurrentVideo}
          onCustomTranscript={handleCustomTranscript}
          onOpenSrtGuide={() => setSrtGuideOpen(true)}
        />
      )}

      {srtGuideOpen && (
        <SrtGuideModal
          onClose={() => setSrtGuideOpen(false)}
          onOpenImporter={() => openSearchModal('paste')}
        />
      )}

      {vocabModalOpen && (
        <VocabularyDeck
          vocabulary={vocabulary}
          onClose={() => setVocabModalOpen(false)}
          onRemove={handleRemoveVocabulary}
          onToggleMastered={handleToggleMastered}
        />
      )}

      {quizModalOpen && (
        <QuizModal
          videoTitle={currentVideo.title}
          summary={summary}
          onClose={() => setQuizModalOpen(false)}
        />
      )}

      {activeWordLookup && (
        <WordLookupModal
          word={activeWordLookup.word}
          contextSentence={activeWordLookup.sentence}
          onClose={() => setActiveWordLookup(null)}
          onSaveVocabulary={handleSaveVocabulary}
          isSaved={vocabulary.some(
            (v) => v.word.toLowerCase() === activeWordLookup.word.toLowerCase()
          )}
        />
      )}
    </div>
  );
}
