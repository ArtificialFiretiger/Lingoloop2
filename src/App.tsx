import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { AddVideoModal } from './components/AddVideoModal';
import { SrtGuideModal } from './components/SrtGuideModal';
import {
  ImportExportModal,
  buildExportBundle,
  downloadJsonFile,
  makeSafeFilename,
} from './components/ImportExportModal';
import { extractYoutubeVideoId } from './utils/transcriptParser';
import { apiUrl } from './utils/api';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Download,
  FileText,
  Film,
  Link as LinkIcon,
  Loader2,
  Play,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';

const VOCAB_STORAGE_KEY = 'cinefrancais_vocab_v1';
const THEME_STORAGE_KEY = 'cinefrancais_theme_v1';
const OFFSET_STORAGE_KEY = 'cinefrancais_subtitle_offsets_v1';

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

  // Server-persisted library of user-added videos / channels
  const [library, setLibrary] = useState<Video[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<string>('ALL');
  const [currentVideoId, setCurrentVideoId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Inline add-video form for the empty library state
  const [inlineUrl, setInlineUrl] = useState('');
  const [inlineAdding, setInlineAdding] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  // Subtitles state for the active video
  const [subtitles, setSubtitles] = useState<SubtitleItem[]>([]);
  const [subtitleSource, setSubtitleSource] = useState<'youtube-transcript' | 'imported' | null>(null);
  const [subtitleLang, setSubtitleLang] = useState<string | null>(null);
  const [subtitlesLoading, setSubtitlesLoading] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translatingIds, setTranslatingIds] = useState<Set<number>>(() => new Set());
  const [subtitleError, setSubtitleError] = useState<string | null>(null);
  const [subtitleErrorCode, setSubtitleErrorCode] = useState<SubtitleErrorCode | null>(null);
  const [saveWarning, setSaveWarning] = useState<string | null>(null);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [summary, setSummary] = useState('');

  const [currentTime, setCurrentTime] = useState(0);
  const [seekRequest, setSeekRequest] = useState<{ time: number; nonce: number } | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [loopIn, setLoopIn] = useState<number | null>(null);
  const [loopOut, setLoopOut] = useState<number | null>(null);
  const [isLoopEnabled, setIsLoopEnabled] = useState(false);
  const [showEnglish, setShowEnglish] = useState(true);
  const [subtitleDelays, setSubtitleDelays] = useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem(OFFSET_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, number>;
        }
      }
    } catch {
      // ignore corrupted storage
    }
    return {};
  });

  // Modals
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalInitialTab, setAddModalInitialTab] = useState<'add' | 'paste'>('add');
  const [importExportOpen, setImportExportOpen] = useState(false);
  const [importExportTab, setImportExportTab] = useState<'import' | 'export'>('import');
  const [importNotice, setImportNotice] = useState<string | null>(null);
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

  const subtitleAbortRef = useRef<AbortController | null>(null);
  const subtitlesRef = useRef<SubtitleItem[]>([]);
  const subtitleSourceRef = useRef<'youtube-transcript' | 'imported' | null>(null);
  const subtitleLangRef = useRef<string | null>(null);
  const summaryRef = useRef('');
  const currentVideoIdRef = useRef<string | null>(null);

  subtitlesRef.current = subtitles;
  subtitleSourceRef.current = subtitleSource;
  subtitleLangRef.current = subtitleLang;
  summaryRef.current = summary;
  currentVideoIdRef.current = currentVideoId;

  const currentVideo = useMemo(
    () => library.find((v) => v.id === currentVideoId) ?? null,
    [library, currentVideoId]
  );

  const channels = useMemo(() => {
    const unique = new Set<string>();
    library.forEach((v) => {
      if (v.channel) unique.add(v.channel);
    });
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [library]);

  const filteredLibrary = useMemo(() => {
    if (selectedChannel === 'ALL') return library;
    return library.filter((v) => v.channel === selectedChannel);
  }, [library, selectedChannel]);

  useEffect(() => {
    if (selectedChannel !== 'ALL' && !channels.includes(selectedChannel)) {
      setSelectedChannel('ALL');
    }
  }, [channels, selectedChannel]);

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

  useEffect(() => {
    try {
      localStorage.setItem(OFFSET_STORAGE_KEY, JSON.stringify(subtitleDelays));
    } catch {
      // ignore storage errors
    }
  }, [subtitleDelays]);

  const currentSubtitleDelay = currentVideoId ? (subtitleDelays[currentVideoId] ?? 0) : 0;

  const handleSubtitleDelayChange = useCallback((nextDelay: number) => {
    const activeId = currentVideoIdRef.current;
    if (!activeId) return;
    setSubtitleDelays((prev) => {
      if (nextDelay === 0) {
        if (!(activeId in prev)) return prev;
        const copy = { ...prev };
        delete copy[activeId];
        return copy;
      }
      return { ...prev, [activeId]: nextDelay };
    });
  }, []);

  const fetchSubtitlesForVideo = useCallback(async (video: Video) => {
    subtitleAbortRef.current?.abort();
    const controller = new AbortController();
    subtitleAbortRef.current = controller;

    setSubtitlesLoading(true);
    setSubtitleError(null);
    setSubtitleErrorCode(null);
    setSaveWarning(null);
    setSubtitles([]);
    setSubtitleSource(null);
    setSubtitleLang(null);
    setSummary(video.description);
    setCurrentTime(0);

    try {
      const res = await fetch(apiUrl('/api/videos/subtitles'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoId: video.id }),
        signal: controller.signal,
      });
      const data = await res.json();

      if (controller.signal.aborted || currentVideoIdRef.current !== video.id) return;

      if (!res.ok) {
        setSubtitleError(data.error || 'Subtitles are unavailable via youtube-transcript.');
        setSubtitleErrorCode((data.errorCode as SubtitleErrorCode) || 'DISABLED');
        return;
      }

      const loadedSubs: SubtitleItem[] = Array.isArray(data.subtitles) ? data.subtitles : [];
      const loadedSource: 'youtube-transcript' | 'imported' = data.source || 'youtube-transcript';
      const loadedLang: string = data.language || 'fr';
      const loadedSummary: string = data.summary || video.description;

      setSubtitles(loadedSubs);
      setSubtitleSource(loadedSource);
      setSubtitleLang(loadedLang);
      setSummary(loadedSummary);

      // Mirror the auto-persisted subtitles into local library state
      setLibrary((prev) =>
        prev.map((v) =>
          v.id === video.id
            ? {
                ...v,
                subtitles: loadedSubs,
                subtitleSource: loadedSource,
                subtitleLanguage: loadedLang,
                summary: loadedSummary,
              }
            : v
        )
      );
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) return;
      setSubtitleError(err?.message || 'Unable to reach subtitle extraction service.');
      setSubtitleErrorCode('NETWORK');
    } finally {
      if (!controller.signal.aborted) {
        setSubtitlesLoading(false);
      }
    }
  }, []);

  const activateVideo = useCallback(
    (video: Video, forceRefetch = false) => {
      subtitleAbortRef.current?.abort();
      setCurrentVideoId(video.id);
      currentVideoIdRef.current = video.id;
      setSaveWarning(null);
      setTranslateError(null);
      setCurrentTime(0);
      setLoopIn(null);
      setLoopOut(null);
      setIsLoopEnabled(false);

      if (!forceRefetch && Array.isArray(video.subtitles) && video.subtitles.length > 0) {
        setSubtitles(video.subtitles);
        setSubtitleSource(video.subtitleSource || 'imported');
        setSubtitleLang(video.subtitleLanguage || 'fr');
        setSummary(video.summary || video.description);
        setSubtitleError(null);
        setSubtitleErrorCode(null);
        setSubtitlesLoading(false);
        return;
      }

      void fetchSubtitlesForVideo(video);
    },
    [fetchSubtitlesForVideo]
  );

  // Load saved library from the server on mount
  useEffect(() => {
    let active = true;
    async function loadLibrary() {
      setLibraryLoading(true);
      setLibraryError(null);
      try {
        const res = await fetch(apiUrl('/api/library'));
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          throw new Error(data.error || 'Could not load your saved library.');
        }
        const videos: Video[] = Array.isArray(data.videos) ? data.videos : [];
        setLibrary(videos);
        if (videos.length > 0) {
          activateVideo(videos[0]);
        }
      } catch (err: any) {
        if (!active) return;
        setLibraryError(err?.message || 'Unable to load saved channels from the server.');
      } finally {
        if (active) setLibraryLoading(false);
      }
    }
    void loadLibrary();
    return () => {
      active = false;
      subtitleAbortRef.current?.abort();
    };
  }, [activateVideo]);

  const persistSubtitles = useCallback(
    async (
      videoId: string,
      nextSubs: SubtitleItem[],
      source: 'youtube-transcript' | 'imported',
      language: string,
      nextSummary: string
    ) => {
      setSaveWarning(null);
      try {
        const res = await fetch(apiUrl(`/api/library/videos/${encodeURIComponent(videoId)}/subtitles`), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subtitles: nextSubs,
            subtitleSource: source,
            subtitleLanguage: language,
            summary: nextSummary,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to save subtitles on the server.');
        }
        if (Array.isArray(data.videos)) {
          setLibrary(data.videos);
        } else if (data.video) {
          setLibrary((prev) => prev.map((v) => (v.id === videoId ? data.video : v)));
        }
      } catch (err: any) {
        setSaveWarning(err?.message || 'Changes could not be saved to the server.');
      }
    },
    []
  );

  const handleVideoAdded = (video: Video, videos: Video[]) => {
    setLibrary(videos);
    setLibraryError(null);
    activateVideo(video);
  };

  const handleInlineAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineError(null);
    const videoId = extractYoutubeVideoId(inlineUrl);
    if (!videoId) {
      setInlineError('Please enter a valid YouTube URL or 11-character video ID.');
      return;
    }

    setInlineAdding(true);
    try {
      const res = await fetch(apiUrl('/api/library/videos'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoId }),
      });
      const data = await res.json();
      if (!res.ok || !data.video) {
        throw new Error(data.error || 'Could not add this YouTube video.');
      }
      setInlineUrl('');
      handleVideoAdded(data.video, Array.isArray(data.videos) ? data.videos : [data.video]);
    } catch (err: any) {
      setInlineError(err?.message || 'Could not save video to the server.');
    } finally {
      setInlineAdding(false);
    }
  };

  const handleDeleteVideo = async (videoId: string) => {
    setDeletingId(videoId);
    setLibraryError(null);
    try {
      const res = await fetch(apiUrl(`/api/library/videos/${encodeURIComponent(videoId)}`), {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not remove video from the server.');
      }
      const nextVideos: Video[] = Array.isArray(data.videos) ? data.videos : [];
      setLibrary(nextVideos);
      if (currentVideoIdRef.current === videoId) {
        subtitleAbortRef.current?.abort();
        if (nextVideos.length > 0) {
          activateVideo(nextVideos[0]);
        } else {
          setCurrentVideoId(null);
          setSubtitles([]);
          setSubtitleSource(null);
          setSubtitleLang(null);
          setSubtitleError(null);
          setSubtitleErrorCode(null);
          setSummary('');
          setCurrentTime(0);
          setLoopIn(null);
          setLoopOut(null);
          setIsLoopEnabled(false);
        }
      }
    } catch (err: any) {
      setLibraryError(err?.message || 'Could not delete video from the server.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleSetLoopIn = useCallback(
    (rawTime: number) => {
      const t = Math.max(0, Math.round(rawTime * 10) / 10);
      setLoopIn(t);
      if (loopOut !== null && t >= loopOut - 0.1) {
        setLoopOut(null);
        setIsLoopEnabled(false);
      } else if (loopOut !== null) {
        setIsLoopEnabled(true);
      }
    },
    [loopOut]
  );

  const handleSetLoopOut = useCallback(
    (rawTime: number) => {
      const t = Math.max(0, Math.round(rawTime * 10) / 10);
      if (loopIn !== null && Math.abs(t - loopIn) < 0.2) {
        return;
      }
      if (loopIn !== null && t < loopIn) {
        // Swap so [loopIn, loopOut] is always ordered
        setLoopOut(loopIn);
        setLoopIn(t);
        setIsLoopEnabled(true);
        return;
      }
      setLoopOut(t);
      if (loopIn !== null) {
        setIsLoopEnabled(true);
      }
    },
    [loopIn]
  );

  const handleClearLoop = useCallback(() => {
    setLoopIn(null);
    setLoopOut(null);
    setIsLoopEnabled(false);
  }, []);

  const handleToggleLoopEnabled = useCallback(() => {
    if (loopIn === null || loopOut === null || loopOut <= loopIn) return;
    setIsLoopEnabled((prev) => {
      const next = !prev;
      if (next && (currentTime >= loopOut || currentTime < loopIn)) {
        setCurrentTime(loopIn);
        setSeekRequest({ time: loopIn, nonce: Date.now() });
      }
      return next;
    });
  }, [loopIn, loopOut, currentTime]);

  const handleJumpToLoopIn = useCallback(() => {
    if (loopIn === null) return;
    setCurrentTime(loopIn);
    setSeekRequest({ time: loopIn, nonce: Date.now() });
  }, [loopIn]);

  const handleTimeUpdate = useCallback(
    (time: number) => {
      if (isLoopEnabled && loopIn !== null && loopOut !== null && loopOut > loopIn + 0.1) {
        if (time >= loopOut) {
          setCurrentTime(loopIn);
          setSeekRequest({ time: loopIn, nonce: Date.now() });
          return;
        }
      }
      setCurrentTime(time);
    },
    [isLoopEnabled, loopIn, loopOut]
  );

  const handleSeek = useCallback((time: number) => {
    setCurrentTime(time);
    setSeekRequest({ time, nonce: Date.now() });
  }, []);

  const handleTranslateMissing = async () => {
    const activeId = currentVideoIdRef.current;
    if (!activeId) return;
    const missing = subtitlesRef.current.filter((s) => !s.english || !s.english.trim()).slice(0, 60);
    if (missing.length === 0) return;

    setTranslating(true);
    setTranslateError(null);
    try {
      const res = await fetch(apiUrl('/api/ai/translate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines: missing.map((m) => m.french) }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setTranslateError(
          (data && typeof data.error === 'string' && data.error) ||
            `Translation failed (HTTP ${res.status}). Please try again.`
        );
        return;
      }
      const translations: string[] = Array.isArray(data?.translations) ? data.translations : [];
      const translationMap = new Map<number, string>();
      missing.forEach((m, i) => {
        if (translations[i]) translationMap.set(m.id, translations[i]);
      });

      const updatedSubs = subtitlesRef.current.map((s) =>
        translationMap.has(s.id) ? { ...s, english: translationMap.get(s.id)! } : s
      );
      const updatedSummary = data?.summary || summaryRef.current;

      if (currentVideoIdRef.current === activeId) {
        setSubtitles(updatedSubs);
        if (data?.summary) setSummary(updatedSummary);
      }

      await persistSubtitles(
        activeId,
        updatedSubs,
        subtitleSourceRef.current || 'imported',
        subtitleLangRef.current || 'fr',
        updatedSummary
      );
    } catch (err: any) {
      setTranslateError(err?.message || 'Unable to reach translation service.');
    } finally {
      setTranslating(false);
    }
  };

  const handleTranslateLine = async (item: SubtitleItem) => {
    const activeId = currentVideoIdRef.current;
    if (!activeId || !item.french.trim()) return;

    setTranslateError(null);
    setTranslatingIds((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });
    try {
      const res = await fetch(apiUrl('/api/ai/translate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines: [item.french] }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setTranslateError(
          (data && typeof data.error === 'string' && data.error) ||
            `Translation failed (HTTP ${res.status}). Please try again.`
        );
        return;
      }
      const translated = Array.isArray(data?.translations) ? data.translations[0] : '';
      if (!translated) {
        setTranslateError('No translation was returned for this line.');
        return;
      }

      const updatedSubs = subtitlesRef.current.map((s) =>
        s.id === item.id ? { ...s, english: translated } : s
      );

      if (currentVideoIdRef.current === activeId) {
        setSubtitles(updatedSubs);
      }

      await persistSubtitles(
        activeId,
        updatedSubs,
        subtitleSourceRef.current || 'imported',
        subtitleLangRef.current || 'fr',
        summaryRef.current
      );
    } catch (err: any) {
      setTranslateError(err?.message || 'Unable to reach translation service.');
    } finally {
      setTranslatingIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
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
    if (!currentVideoIdRef.current) return;
    const activeId = currentVideoIdRef.current;
    setSubtitles(customSubs);
    setSubtitleSource('imported');
    setSubtitleLang('fr');
    setSummary(customSummary);
    setSubtitleError(null);
    setSubtitleErrorCode(null);
    setCurrentTime(0);
    void persistSubtitles(activeId, customSubs, 'imported', 'fr', customSummary);
  };

  const openAddModal = (tab: 'add' | 'paste' = 'add') => {
    setAddModalInitialTab(tab);
    setAddModalOpen(true);
  };

  const openImportExport = (tab: 'import' | 'export') => {
    setImportExportTab(tab);
    setImportExportOpen(true);
  };

  const handleLibraryImported = (
    nextVideos: Video[],
    result: { importedCount: number; updatedCount: number; skippedCount: number }
  ) => {
    setLibrary(nextVideos);
    setLibraryError(null);
    const parts: string[] = [];
    if (result.importedCount > 0) {
      parts.push(`added ${result.importedCount}`);
    }
    if (result.updatedCount > 0) {
      parts.push(`updated ${result.updatedCount}`);
    }
    if (result.skippedCount > 0) {
      parts.push(`skipped ${result.skippedCount}`);
    }
    setImportNotice(
      parts.length > 0 ? `Library imported (${parts.join(', ')}).` : 'Library imported.'
    );
    if (nextVideos.length > 0) {
      const stillPresent = nextVideos.find((v) => v.id === currentVideoIdRef.current);
      activateVideo(stillPresent ?? nextVideos[0]);
    } else {
      setCurrentVideoId(null);
      setSubtitles([]);
      setSubtitleSource(null);
      setSubtitleLang(null);
      setSummary('');
    }
  };

  const handleExportActiveVideo = () => {
    if (!currentVideo) return;
    const filename = makeSafeFilename(currentVideo.title, currentVideo.id);
    downloadJsonFile(buildExportBundle([currentVideo]), `cinefrancais-${filename}.json`);
  };

  return (
    <div id="top" className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors">
      <Navbar
        onOpenAddVideo={() => openAddModal('add')}
        onOpenVocabulary={() => setVocabModalOpen(true)}
        savedCount={vocabulary.length}
        isDark={isDark}
        onToggleTheme={() => setIsDark(!isDark)}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-10">
        {libraryError && (
          <div className="px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{libraryError}</span>
          </div>
        )}

        {saveWarning && (
          <div className="px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{saveWarning}</span>
          </div>
        )}

        {importNotice && (
          <div className="px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{importNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setImportNotice(null)}
              className="text-emerald-800 dark:text-emerald-200 font-semibold hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {translateError && (
          <div className="px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="break-words">{translateError}</span>
            </div>
            <button
              type="button"
              onClick={() => setTranslateError(null)}
              className="text-amber-800 dark:text-amber-200 font-semibold hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {libraryLoading ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-14 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-7 h-7 animate-spin text-indigo-500" />
            <p className="text-sm font-medium">Loading your saved channels...</p>
          </div>
        ) : !currentVideo ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-12 shadow-sm max-w-2xl mx-auto text-center space-y-6">
            <div className="w-12 h-12 rounded-2xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
              <Film className="w-6 h-6" />
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Add your first YouTube video
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg mx-auto">
                Channels and videos you add—along with any uploaded or fetched subtitles—are stored on the server in your Curated Channels library.
              </p>
            </div>

            <form onSubmit={handleInlineAddSubmit} className="space-y-3 text-left max-w-lg mx-auto">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="relative flex-1">
                  <LinkIcon className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={inlineUrl}
                    onChange={(e) => setInlineUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={inlineAdding || !inlineUrl.trim()}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-xs rounded-xl transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  {inlineAdding ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                  <span>{inlineAdding ? 'Adding...' : 'Add Video'}</span>
                </button>
              </div>
              {inlineError && (
                <p className="text-xs text-amber-700 dark:text-amber-300">{inlineError}</p>
              )}
            </form>

            <div className="flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => openImportExport('import')}
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 underline underline-offset-2 hover:text-indigo-500 dark:hover:text-indigo-300 transition-colors"
              >
                Import Library JSON
              </button>
              <button
                type="button"
                onClick={() => setSrtGuideOpen(true)}
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 underline underline-offset-2 hover:text-indigo-500 dark:hover:text-indigo-300 transition-colors"
              >
                How to add SRT / JSON3?
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left: YouTube Player & Metadata */}
            <div className="lg:col-span-7 space-y-5">
              <VideoPlayer
                videoId={currentVideo.id}
                seekRequest={seekRequest}
                onTimeUpdate={handleTimeUpdate}
                playbackRate={playbackRate}
                onSpeedChange={setPlaybackRate}
                loopIn={loopIn}
                loopOut={loopOut}
                isLoopEnabled={isLoopEnabled}
                onSetLoopIn={handleSetLoopIn}
                onSetLoopOut={handleSetLoopOut}
                onToggleLoopEnabled={handleToggleLoopEnabled}
                onClearLoop={handleClearLoop}
                onJumpToLoopIn={handleJumpToLoopIn}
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
                      onClick={() => openAddModal('paste')}
                      className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Import SRT / JSON3</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportActiveVideo}
                      className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export</span>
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
                translatingIds={translatingIds}
                source={subtitleSource}
                language={subtitleLang}
                onSeek={handleSeek}
                onWordClick={(word, sentence) => setActiveWordLookup({ word, sentence })}
                showEnglish={showEnglish}
                onToggleEnglish={() => setShowEnglish(!showEnglish)}
                onRetry={() => activateVideo(currentVideo, true)}
                onOpenImport={() => openAddModal('paste')}
                onOpenSrtGuide={() => setSrtGuideOpen(true)}
                onTranslateMissing={handleTranslateMissing}
                onTranslateLine={handleTranslateLine}
                subtitleDelay={currentSubtitleDelay}
                onSubtitleDelayChange={handleSubtitleDelayChange}
                error={subtitleError}
                errorCode={subtitleErrorCode}
              />
            </div>
          </div>
        )}

        {/* Curated Channels (User-Added Server Library) */}
        <section id="featured" className="pt-8 border-t border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                Curated Channels
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Channels and videos you have added, stored on the server with any uploaded subtitles.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => openImportExport('import')}
                className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import</span>
              </button>
              <button
                type="button"
                onClick={() => openImportExport('export')}
                disabled={library.length === 0}
                className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export</span>
              </button>
              <button
                type="button"
                onClick={() => openAddModal('add')}
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Add YouTube Video</span>
              </button>
            </div>
          </div>

          {channels.length > 1 && (
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
              <button
                type="button"
                onClick={() => setSelectedChannel('ALL')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  selectedChannel === 'ALL'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                All Channels ({library.length})
              </button>
              {channels.map((channel) => (
                <button
                  type="button"
                  key={channel}
                  onClick={() => setSelectedChannel(channel)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    selectedChannel === channel
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {channel}
                </button>
              ))}
            </div>
          )}

          {library.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No channels added yet. Paste a YouTube URL above to build your library.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {filteredLibrary.map((video) => {
                const isSelected = currentVideo?.id === video.id;
                const savedLineCount = Array.isArray(video.subtitles) ? video.subtitles.length : 0;

                return (
                  <div
                    key={video.id}
                    className={`group relative rounded-2xl bg-white dark:bg-slate-900 border overflow-hidden transition-all ${
                      isSelected
                        ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                        : 'border-slate-200 dark:border-slate-800 hover:border-indigo-400/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => activateVideo(video)}
                      className="w-full text-left cursor-pointer block"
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
                      <div className="p-4 pr-10 space-y-1.5">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          <span>{video.channel}</span>
                          <span aria-hidden="true"> · </span>
                          <span
                            className={
                              savedLineCount > 0
                                ? 'text-indigo-600 dark:text-indigo-400 font-medium tabular-nums'
                                : 'text-slate-400 dark:text-slate-500'
                            }
                          >
                            {savedLineCount > 0 ? `${savedLineCount} lines` : 'No subtitles'}
                          </span>
                        </p>
                        <h3 className="font-semibold text-sm text-slate-900 dark:text-white line-clamp-2 leading-snug">
                          {video.title}
                        </h3>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteVideo(video.id);
                      }}
                      disabled={deletingId === video.id}
                      aria-label={`Remove ${video.title}`}
                      title="Remove from library"
                      className="absolute bottom-3 right-2.5 p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50 transition-colors"
                    >
                      {deletingId === video.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Modals */}
      {addModalOpen && (
        <AddVideoModal
          initialTab={addModalInitialTab}
          activeVideoId={currentVideo?.id ?? null}
          activeVideoTitle={currentVideo?.title ?? null}
          onClose={() => setAddModalOpen(false)}
          onVideoAdded={handleVideoAdded}
          onCustomTranscript={handleCustomTranscript}
          onOpenSrtGuide={() => setSrtGuideOpen(true)}
        />
      )}

      {importExportOpen && (
        <ImportExportModal
          initialTab={importExportTab}
          videos={library}
          activeVideo={currentVideo}
          onClose={() => setImportExportOpen(false)}
          onLibraryImported={handleLibraryImported}
        />
      )}

      {srtGuideOpen && (
        <SrtGuideModal
          onClose={() => setSrtGuideOpen(false)}
          onOpenImporter={() => openAddModal('paste')}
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

      {quizModalOpen && currentVideo && (
        <QuizModal
          videoTitle={currentVideo.title}
          summary={summary}
          subtitles={subtitles}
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
