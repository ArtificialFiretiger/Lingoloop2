import React, { useEffect, useState } from 'react';
import { SubtitleItem, Video } from '../types';
import {
  extractYoutubeVideoId,
  isYoutubeTimedtextUrl,
  parseTranscriptText,
} from '../utils/transcriptParser';
import { apiUrl } from '../utils/api';
import {
  AlertCircle,
  FileText,
  Link as LinkIcon,
  Loader2,
  Plus,
  Upload,
  X,
} from 'lucide-react';

interface AddVideoModalProps {
  initialTab?: 'add' | 'paste';
  activeVideoId?: string | null;
  activeVideoTitle?: string | null;
  onClose: () => void;
  onVideoAdded: (video: Video, videos: Video[]) => void;
  onCustomTranscript: (subtitles: SubtitleItem[], summary: string) => void;
  onOpenSrtGuide?: () => void;
}

export const AddVideoModal: React.FC<AddVideoModalProps> = ({
  initialTab = 'add',
  activeVideoId,
  activeVideoTitle,
  onClose,
  onVideoAdded,
  onCustomTranscript,
  onOpenSrtGuide,
}) => {
  const [customUrl, setCustomUrl] = useState('');
  const [rawTranscriptText, setRawTranscriptText] = useState('');
  const [activeTab, setActiveTab] = useState<'add' | 'paste'>(initialTab);
  const [loading, setLoading] = useState(false);
  const [urlLoading, setUrlLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const videoId = extractYoutubeVideoId(customUrl);
    if (!videoId) {
      setErrorMsg('Please enter a valid YouTube URL or 11-character video ID.');
      return;
    }

    setUrlLoading(true);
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
      onVideoAdded(data.video, Array.isArray(data.videos) ? data.videos : [data.video]);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not save video to the server.');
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

    if (!activeVideoId) {
      setErrorMsg('Add and select a YouTube video first before importing subtitles.');
      return;
    }

    let textToParse = rawTranscriptText.trim();
    if (!textToParse) {
      setErrorMsg('Paste JSON3, SRT, VTT, YouTube transcript text, or a timedtext URL.');
      return;
    }

    setLoading(true);

    // If user pasted a YouTube timedtext URL from DevTools, fetch it securely server-side
    if (isYoutubeTimedtextUrl(textToParse)) {
      try {
        const fetchRes = await fetch(apiUrl('/api/videos/timedtext-url'), {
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

    // Load subtitles directly without any upfront AI parsing or translation
    setLoading(false);
    const summary = `Loaded ${parsed.length} caption segments. Translate individual snippets or batches when needed.`;
    onCustomTranscript(parsed, summary);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-video-modal-title"
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-6 shadow-2xl relative flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            {activeTab === 'add' ? (
              <Plus className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            ) : (
              <FileText className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            )}
            <h2
              id="add-video-modal-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              {activeTab === 'add' ? 'Add YouTube Video' : 'Import SRT / JSON3'}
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
              setActiveTab('add');
              setErrorMsg(null);
            }}
            className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'add'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Add YouTube Video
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
            Import SRT / JSON3
          </button>
        </div>

        {errorMsg && (
          <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="space-y-6 flex-1 overflow-y-auto pr-1">
          {activeTab === 'add' ? (
            <form onSubmit={handleAddSubmit} className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                  Paste a YouTube video URL or 11-character Video ID
                </label>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  The video and its channel are saved on the server under your Curated Channels library.
                </p>
                <div className="flex items-center gap-2 pt-1">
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
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-xs rounded-xl transition-colors inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                  >
                    {urlLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    <span>{urlLoading ? 'Adding...' : 'Add to Library'}</span>
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <form onSubmit={handleImportTranscript} className="space-y-4">
              {!activeVideoId ? (
                <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 space-y-2">
                  <p className="font-semibold text-slate-900 dark:text-white">
                    No video selected yet
                  </p>
                  <p>
                    Add a YouTube video first so your imported subtitles can be saved with it on the server.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('add');
                      setErrorMsg(null);
                    }}
                    className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                  >
                    Go to Add YouTube Video
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                        Paste JSON3, timedtext URL, .SRT, .VTT, or YouTube transcript
                      </label>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {activeVideoTitle ? `Saving to "${activeVideoTitle}". ` : ''}
                        Loaded directly with timestamps preserved and no upfront translation.{' '}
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
                    {loading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileText className="w-4 h-4" />
                    )}
                    <span>{loading ? 'Loading subtitles...' : 'Save & Load Subtitles'}</span>
                  </button>
                </>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
