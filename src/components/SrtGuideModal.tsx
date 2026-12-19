import React, { useEffect, useState } from 'react';
import { Check, Copy, FileText, X } from 'lucide-react';

interface SrtGuideModalProps {
  onClose: () => void;
  onOpenImporter?: () => void;
}

const EXAMPLE_SRT = `1
00:00:00,000 --> 00:00:04,200
Bonjour à tous et bienvenue.

2
00:00:04,500 --> 00:00:08,000
Aujourd'hui, nous allons apprendre le français.`;

export const SrtGuideModal: React.FC<SrtGuideModalProps> = ({
  onClose,
  onOpenImporter,
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleCopyExample = async () => {
    try {
      await navigator.clipboard.writeText(EXAMPLE_SRT);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="srt-guide-title"
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full p-6 shadow-2xl relative flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h2 id="srt-guide-title" className="text-lg font-bold text-slate-900 dark:text-white">
              How to manually add SRT subtitles
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-5 space-y-5 text-sm text-slate-600 dark:text-slate-300">
          <ol className="space-y-3 list-decimal list-inside leading-relaxed">
            <li>
              <strong className="text-slate-900 dark:text-white">Get your subtitles:</strong>{' '}
              Use a <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">.srt</code> or{' '}
              <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">.vtt</code> file, or open the video on YouTube, expand its description, click <strong className="text-slate-900 dark:text-white">Show transcript</strong>, and copy the timestamped lines.
            </li>
            <li>
              <strong className="text-slate-900 dark:text-white">Open the importer:</strong>{' '}
              Click <strong className="text-slate-900 dark:text-white">Import SRT / Transcript</strong> under the video player (or inside the subtitle panel if extraction fails).
            </li>
            <li>
              <strong className="text-slate-900 dark:text-white">Upload or paste:</strong>{' '}
              Choose <strong className="text-slate-900 dark:text-white">Upload File</strong> for a{' '}
              <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">.srt</code>,{' '}
              <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">.vtt</code>, or{' '}
              <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">.txt</code> file, or paste the text directly into the box.
            </li>
            <li>
              <strong className="text-slate-900 dark:text-white">Parse & translate:</strong>{' '}
              Click <strong className="text-slate-900 dark:text-white">Parse &amp; Translate Subtitles</strong>. Timestamps are parsed directly with no AI subtitle generation, synced to the player for click-to-seek and looping, and translated into English automatically.
            </li>
          </ol>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Example .srt format
              </span>
              <button
                type="button"
                onClick={handleCopyExample}
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy example'}</span>
              </button>
            </div>
            <pre className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-800 dark:text-slate-200 overflow-x-auto leading-relaxed">
              {EXAMPLE_SRT}
            </pre>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            You can also paste <code className="font-mono">.vtt</code> cues (using <code className="font-mono">.</code> instead of <code className="font-mono">,</code> for milliseconds) or YouTube transcript lines such as <code className="font-mono">0:00 Bonjour à tous</code>. If a file has more than 60 lines, click <strong className="text-slate-700 dark:text-slate-200">Translate</strong> in the subtitle panel header to translate the next batch.
          </p>
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors whitespace-nowrap"
          >
            Close
          </button>
          {onOpenImporter && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenImporter();
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Open Importer</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
