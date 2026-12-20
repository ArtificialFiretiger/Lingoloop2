import React, { useEffect, useMemo, useState } from 'react';
import { Video } from '../types';
import { apiUrl } from '../utils/api';
import { extractYoutubeVideoId } from '../utils/transcriptParser';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Loader2,
  Upload,
  X,
} from 'lucide-react';

interface ImportExportModalProps {
  initialTab?: 'import' | 'export';
  videos: Video[];
  activeVideo: Video | null;
  onClose: () => void;
  onLibraryImported: (
    videos: Video[],
    summary: { importedCount: number; updatedCount: number; skippedCount: number }
  ) => void;
}

interface ParsedImportPreview {
  items: Record<string, unknown>[];
  validCount: number;
  skippedCount: number;
  totalLines: number;
  sample: Array<{ title: string; channel: string; lineCount: number }>;
  error: string | null;
}

export function buildExportBundle(videos: Video[]) {
  return {
    format: 'cinefrancais-library',
    version: 1,
    exportedAt: new Date().toISOString(),
    videos: videos.map((v) => ({
      id: v.id,
      youtubeUrl: `https://www.youtube.com/watch?v=${v.id}`,
      title: v.title,
      channel: v.channel,
      duration: v.duration,
      level: v.level,
      thumbnail: v.thumbnail,
      description: v.description,
      tags: v.tags,
      hasCaptions: v.hasCaptions,
      addedAt: v.addedAt,
      subtitles: Array.isArray(v.subtitles) ? v.subtitles : [],
      subtitleSource: v.subtitleSource ?? null,
      subtitleLanguage: v.subtitleLanguage ?? null,
      summary: v.summary ?? v.description,
    })),
  };
}

export function downloadJsonFile(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function makeSafeFilename(label: string, fallback = 'video'): string {
  const cleaned = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

function parseImportText(rawText: string): ParsedImportPreview {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { items: [], validCount: 0, skippedCount: 0, totalLines: 0, sample: [], error: null };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      items: [],
      validCount: 0,
      skippedCount: 0,
      totalLines: 0,
      sample: [],
      error: 'Invalid JSON. Upload or paste a file exported from CinéFrançais.',
    };
  }

  let candidateList: unknown[] = [];
  if (Array.isArray(parsed)) {
    candidateList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.videos)) {
      candidateList = obj.videos;
    } else if (obj.id || obj.youtubeUrl || obj.url) {
      candidateList = [obj];
    }
  }

  if (candidateList.length === 0) {
    return {
      items: [],
      validCount: 0,
      skippedCount: 0,
      totalLines: 0,
      sample: [],
      error: 'No videos found in this JSON file.',
    };
  }

  const validItems: Record<string, unknown>[] = [];
  const sample: Array<{ title: string; channel: string; lineCount: number }> = [];
  let skippedCount = 0;
  let totalLines = 0;

  for (const entry of candidateList) {
    if (!entry || typeof entry !== 'object') {
      skippedCount++;
      continue;
    }
    const obj = entry as Record<string, unknown>;
    const rawId = obj.id ?? obj.youtubeUrl ?? obj.url;
    const videoId = typeof rawId === 'string' ? extractYoutubeVideoId(rawId) : null;
    if (!videoId) {
      skippedCount++;
      continue;
    }
    const lineCount = Array.isArray(obj.subtitles) ? obj.subtitles.length : 0;
    totalLines += lineCount;
    validItems.push(obj);
    if (sample.length < 5) {
      sample.push({
        title: typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : videoId,
        channel:
          typeof obj.channel === 'string' && obj.channel.trim() ? obj.channel.trim() : 'YouTube',
        lineCount,
      });
    }
  }

  return {
    items: validItems,
    validCount: validItems.length,
    skippedCount,
    totalLines,
    sample,
    error:
      validItems.length === 0 ? 'No valid YouTube video IDs or URLs were found.' : null,
  };
}

export const ImportExportModal: React.FC<ImportExportModalProps> = ({
  initialTab = 'import',
  videos,
  activeVideo,
  onClose,
  onLibraryImported,
}) => {
  const [activeTab, setActiveTab] = useState<'import' | 'export'>(initialTab);
  const [rawJson, setRawJson] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const preview = useMemo(() => parseImportText(rawJson), [rawJson]);

  const totalLibraryLines = useMemo(
    () => videos.reduce((sum, v) => sum + (Array.isArray(v.subtitles) ? v.subtitles.length : 0), 0),
    [videos]
  );

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      setRawJson(text);
    } catch {
      setErrorMsg('Could not read the selected JSON file.');
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (preview.error || preview.validCount === 0) {
      setErrorMsg(preview.error || 'Upload or paste a valid library JSON file first.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(apiUrl('/api/library/import'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videos: preview.items, mode: importMode }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(data?.videos)) {
        throw new Error(data?.error || `Import failed (HTTP ${res.status}).`);
      }
      onLibraryImported(data.videos, {
        importedCount: Number(data.importedCount) || 0,
        updatedCount: Number(data.updatedCount) || 0,
        skippedCount: Number(data.skippedCount) || 0,
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not import library backup.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportAll = () => {
    if (videos.length === 0) return;
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadJsonFile(buildExportBundle(videos), `cinefrancais-library-${dateStamp}.json`);
  };

  const handleExportActive = () => {
    if (!activeVideo) return;
    const name = makeSafeFilename(activeVideo.title, activeVideo.id);
    downloadJsonFile(buildExportBundle([activeVideo]), `cinefrancais-${name}.json`);
  };

  const handleCopyJson = async () => {
    if (videos.length === 0) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(buildExportBundle(videos), null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMsg('Clipboard access was denied. Use the Download button instead.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-export-title"
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-6 shadow-2xl relative flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            {activeTab === 'import' ? (
              <Upload className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            ) : (
              <Download className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            )}
            <h2 id="import-export-title" className="text-lg font-bold text-slate-900 dark:text-white">
              Import &amp; Export Library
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
              setActiveTab('import');
              setErrorMsg(null);
            }}
            className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'import'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Import JSON
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('export');
              setErrorMsg(null);
            }}
            className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'export'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Export JSON
          </button>
        </div>

        {errorMsg && (
          <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto pr-1">
          {activeTab === 'import' ? (
            <form onSubmit={handleImportSubmit} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                    Upload or paste an exported YouTube + subtitles JSON file
                  </label>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Restores YouTube links, channel metadata, uploaded subtitles, and any saved translations.
                  </p>
                </div>

                <label className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Choose .json</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <textarea
                rows={7}
                value={rawJson}
                onChange={(e) => {
                  setRawJson(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder='{ "format": "cinefrancais-library", "version": 1, "videos": [ ... ] }'
                className="w-full p-3 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />

              {preview.error && (
                <p className="text-xs text-amber-700 dark:text-amber-300">{preview.error}</p>
              )}

              {preview.validCount > 0 && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-2">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
                    Ready to import: {preview.validCount} {preview.validCount === 1 ? 'video' : 'videos'} · {preview.totalLines} subtitle lines
                    {preview.skippedCount > 0 ? ` · ${preview.skippedCount} skipped` : ''}
                  </p>
                  <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {preview.sample.map((s, idx) => (
                      <li key={idx} className="truncate">
                        <span className="font-medium text-slate-900 dark:text-white">{s.title}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{s.channel}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="tabular-nums">{s.lineCount} lines</span>
                      </li>
                    ))}
                    {preview.validCount > preview.sample.length && (
                      <li className="text-slate-400">
                        + {preview.validCount - preview.sample.length} more…
                      </li>
                    )}
                  </ul>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setImportMode('merge')}
                    className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      importMode === 'merge'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Merge with Library
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('replace')}
                    className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      importMode === 'replace'
                        ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Replace Library
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={submitting || preview.validCount === 0}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-xs rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  <span>{submitting ? 'Importing...' : 'Import to Server'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Export Entire Library
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {videos.length} {videos.length === 1 ? 'video' : 'videos'} · {totalLibraryLines} saved subtitle lines
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportAll}
                    disabled={videos.length === 0}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download Library JSON</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyJson}
                    disabled={videos.length === 0}
                    className="px-4 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 disabled:opacity-50 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copied ? 'Copied' : 'Copy JSON'}</span>
                  </button>
                </div>
              </div>

              {activeVideo && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Export Current Video Only
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {activeVideo.title} · {Array.isArray(activeVideo.subtitles) ? activeVideo.subtitles.length : 0} subtitle lines
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleExportActive}
                    className="px-4 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download Video JSON</span>
                  </button>
                </div>
              )}

              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Each exported entry includes its YouTube URL, channel, title, timestamps, French captions, and any saved English translations so you can back up or move your library between devices and servers.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
