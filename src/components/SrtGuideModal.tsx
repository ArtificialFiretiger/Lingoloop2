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

const EXAMPLE_JSON3 = `{
  "events": [
    { "tStartMs": 0, "dDurationMs": 4200, "segs": [{ "utf8": "Bonjour à tous et bienvenue." }] },
    { "tStartMs": 4500, "dDurationMs": 3500, "segs": [{ "utf8": "Aujourd'hui, nous allons apprendre le français." }] }
  ]
}`;

export const SrtGuideModal: React.FC<SrtGuideModalProps> = ({
  onClose,
  onOpenImporter,
}) => {
  const [activeExample, setActiveExample] = useState<'json3' | 'srt'>('json3');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const currentExample = activeExample === 'json3' ? EXAMPLE_JSON3 : EXAMPLE_SRT;

  const handleCopyExample = async () => {
    try {
      await navigator.clipboard.writeText(currentExample);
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
              How to add YouTube JSON3 or SRT subtitles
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
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              Option A — Grab YouTube&apos;s timedtext (json3) via DevTools
            </h3>
            <ol className="space-y-2 list-decimal list-inside leading-relaxed text-[13px]">
              <li>Open the YouTube video and pause it.</li>
              <li>
                Press <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">F12</code>{' '}
                (or <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">Ctrl+Shift+I</code> /{' '}
                <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">Cmd+Option+I</code>) to open Developer Tools and click the <strong className="text-slate-900 dark:text-white">Network</strong> tab.
              </li>
              <li>
                Type <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">timedtext</code> into the Network filter box.
              </li>
              <li>
                Toggle <strong className="text-slate-900 dark:text-white">CC (Closed Captions)</strong> off and back on in the video player so a new request appears.
              </li>
              <li>
                Right-click the <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">timedtext?...</code> entry and choose <strong className="text-slate-900 dark:text-white">Copy → Copy link address</strong> (or click the entry → <strong className="text-slate-900 dark:text-white">Response</strong> tab and copy the raw <code className="font-mono text-xs">json3</code> text directly).
              </li>
              <li>
                Paste it directly into the <strong className="text-slate-900 dark:text-white">Import SRT / JSON3</strong> tab — no conversion to SRT needed!
              </li>
            </ol>
          </div>

          <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              Option B — Upload .srt, .vtt, .json3, or copy YouTube&apos;s transcript
            </h3>
            <p className="text-[13px] leading-relaxed">
              You can also click <strong className="text-slate-900 dark:text-white">Upload File</strong> in the importer for any{' '}
              <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">.json</code>,{' '}
              <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">.json3</code>,{' '}
              <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">.srt</code>,{' '}
              <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">.vtt</code>, or{' '}
              <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">.txt</code> file, or paste YouTube&apos;s timestamped lines (<code className="font-mono text-xs">0:00 Bonjour à tous</code>).
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setActiveExample('json3');
                    setCopied(false);
                  }}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    activeExample === 'json3'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  json3 example
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveExample('srt');
                    setCopied(false);
                  }}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    activeExample === 'srt'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  .srt example
                </button>
              </div>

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
              {currentExample}
            </pre>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Uploaded or pasted subtitles load immediately with timestamps preserved and no upfront translation. Click <strong className="text-slate-700 dark:text-slate-200">Translate</strong> on any snippet to translate it on demand, or <strong className="text-slate-700 dark:text-slate-200">Translate All</strong> in the subtitle panel header for batches of up to 60 lines.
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
