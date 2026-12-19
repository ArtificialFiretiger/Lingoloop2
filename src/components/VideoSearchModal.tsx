import React, { useState } from 'react';
import { SubtitleItem, Video } from '../types';
import { extractYoutubeVideoId, isYoutubeTimedtextUrl, parseTranscriptText } from '../utils/transcriptParser';
import { AlertCircle, FileText, Link as LinkIcon, Loader2, Search, Upload, X } from 'lucide-react';

interface VideoSearchModalProps {
  initialTab?: 'search' | 'paste';
  onClose: () => void;
  onSelectVideo: (video: Video) => void;
  onCustomTranscript: (subtitles: SubtitleItem[], summary: string) => void;
  onOpenSrtGuide?: () => void;
}

export const VideoSearchModal: React.FC<VideoSearchModalProps> = ({
  initialTab = 'search',
  onClose,
  onSelectVideo,
  onCustomTranscript,
  onOpenSrtGuide,
}) => {
  const [query, setQuery] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [rawTranscriptText, setRawTranscriptText] = useState('');
  const [activeTab, setActiveTab] = useState<'search' | 'paste'>(initialTab);
  const [loading, setLoading] = useState(false);
  const [urlLoading, setUrlLoading] = useState(false);
  const [results, setResults] = useState<Video[]>([]);
  const [searched, setSearched] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/videos/search?q=${encodeURIComponent(query.trim())}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Search failed.');
      }
      setResults(Array.isArray(data) ? data : []);
      setSearched(true);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to search YouTube right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const videoId = extractYoutubeVideoId(customUrl);
    if (!videoId) {
      setErrorMsg('Please enter a valid YouTube URL or 11-character video ID.');
      return;
    }

    setUrlLoading(true);
    try {
      const res = await fetch(`/api/videos/meta?id=${encodeURIComponent(videoId)}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not verify this YouTube video.');
      }
      onSelectVideo(data);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not load video metadata.');
    } finally {
      setUrlLoading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      setRawTranscriptText(text);
    } catch {
      setErrorMsg('Could not read the selected subtitle file.');
    }
  };

  const handleImportTranscript = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    let textToParse = rawTranscriptText.trim();
    if (!textToParse) {
      setErrorMsg('Paste JSON3, SRT, VTT, YouTube transcript text, or a timedtext URL.');
      return;
    }

    setLoading(true);

    // If user pasted a YouTube timedtext URL from DevTools, fetch it securely server-side
    if (isYoutubeTimedtextUrl(textToParse)) {
      try {
        const fetchRes = await fetch('/api/videos/timedtext-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: textToParse }),
        });
        const fetchData = await fetchRes.json();
        if (!fetchRes.ok || !fetchData.raw) {
          setLoading(false);
          setErrorMsg(
            fetchData.error ||
              'Could not load that timedtext URL. Try pasting the JSON3 response text directly.'
          );
          return;
        }
        textToParse = fetchData.raw;
      } catch {
        setLoading(false);
        setErrorMsg(
          'Could not fetch that timedtext URL. In DevTools, copy the Response JSON3 text and paste it directly.'
        );
        return;
      }
    }

    const parsed = parseTranscriptText(textToParse);
    if (parsed.length === 0) {
      setLoading(false);
      setErrorMsg(
        'No subtitle lines detected. Paste YouTube json3, timedtext XML, SRT, VTT, or transcript text.'
      );
      return;
    }

    // Immediately load parsed French subtitles (zero AI used for subtitle parsing)
    let summary = `Imported ${parsed.length} caption segments.`;
    let finalSubs = parsed;

    try {
      const res = await fetch('/api/ai/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines: parsed.slice(0, 60).map((s) => s.french) }),
      });
      if (res.ok) {
        const data = await res.json();
        const translations: string[] = Array.isArray(data.translations) ? data.translations : [];
        finalSubs = parsed.map((sub, i) => ({
          ...sub,
          english: translations[i] || '',
        }));
        if (data.summary) summary = data.summary;
      }
    } catch {
      // Keep the parsed French subtitles even if translation temporarily fails
    } finally {
      setLoading(false);
    }

    onCustomTranscript(finalSubs, summary);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-6 shadow-2xl relative flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Search className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Find French YouTube Video
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Segmented tabs */}
        <div className="flex items-center gap-1 p-1 my-4 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
          <button
            type="button"
            onClick={() => {
              setActiveTab('search');
              setErrorMsg(null);
            }}
            className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'search'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Search YouTube (CC)
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('paste');
              setErrorMsg(null);
            }}
            className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'paste'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Import Transcript / SRT
          </button>
        </div>

        {errorMsg && (
          <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="space-y-6 flex-1 overflow-y-auto pr-1">
          {activeTab === 'search' ? (
            <>
              <form onSubmit={handleSearch} className="space-y-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Search real YouTube videos filtered for Subtitles / CC
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="e.g. innerFrench, HugoDécrypte, cuisine, Paris..."
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading || !query.trim()}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-xs rounded-xl transition-colors inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                  >
                    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Search</span>
                  </button>
                </div>
              </form>

              <form
                onSubmit={handleCustomSubmit}
                className="space-y-2 pt-4 border-t border-slate-200 dark:border-slate-800"
              >
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Or paste a YouTube URL / Video ID
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <LinkIcon className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                    <input
                      type="text"
                      value={customUrl}
                      onChange={(e) => setCustomUrl(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=BC6Wa27VVz0"
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={urlLoading || !customUrl.trim()}
                    className="px-5 py-2.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 disabled:opacity-50 text-white font-semibold text-xs rounded-xl transition-colors inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                  >
                    {urlLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Load</span>
                  </button>
                </div>
              </form>

              {searched && (
                <div className="space-y-3 pt-2">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    YouTube Results ({results.length})
                  </h3>
                  {results.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4">
                      No captioned videos matched that query. Try another search term.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5">
                      {results.map((video) => (
                        <button
                          type="button"
                          key={video.id}
                          onClick={() => {
                            onSelectVideo(video);
                            onClose();
                          }}
                          className="w-full text-left flex items-center gap-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 cursor-pointer transition-colors group"
                        >
                          <img
                            src={video.thumbnail}
                            alt={video.title}
                            referrerPolicy="no-referrer"
                            className="w-28 h-16 object-cover rounded-lg shrink-0 bg-slate-900"
                          />
                          <div className="flex-1 min-w-0 space-y-1">
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              <span>{video.channel}</span>
                              <span aria-hidden="true"> · </span>
                              <span className="tabular-nums">{video.duration}</span>
                              {video.hasCaptions && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span className="text-indigo-600 dark:text-indigo-400 font-medium">CC</span>
                                </>
                              )}
                            </p>
                            <h4 className="text-sm font-semibold text-slate-900 dark:text-white line-clamp-2 leading-snug">
                              {video.title}
                            </h4>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <form onSubmit={handleImportTranscript} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                    Paste JSON3, timedtext URL, .SRT, .VTT, or YouTube transcript
                  </label>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Parsed deterministically (timestamps preserved, no AI subtitle generation). English translations are added automatically.{' '}
                    {onOpenSrtGuide && (
                      <button
                        type="button"
                        onClick={onOpenSrtGuide}
                        className="font-medium text-indigo-600 dark:text-indigo-400 underline underline-offset-2 hover:text-indigo-500 dark:hover:text-indigo-300 transition-colors"
                      >
                        How to add SRT / JSON3?
                      </button>
                    )}
                  </p>
                </div>

                <label className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload File</span>
                  <input
                    type="file"
                    accept=".srt,.vtt,.txt,.json,.json3"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <textarea
                rows={9}
                value={rawTranscriptText}
                onChange={(e) => setRawTranscriptText(e.target.value)}
                placeholder={`Paste:\n• YouTube timedtext URL (https://www.youtube.com/api/timedtext?...)\n• Raw json3 ({ "events": [...] })\n• .srt / .vtt cues\n• Or YouTube "Show transcript" lines (0:00 Bonjour à tous...)`}
                className="w-full p-3 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />

              <button
                type="submit"
                disabled={loading || !rawTranscriptText.trim()}
                className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-xs rounded-xl transition-colors inline-flex items-center justify-center gap-2"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                <span>{loading ? 'Parsing & translating...' : 'Parse & Translate Subtitles'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
