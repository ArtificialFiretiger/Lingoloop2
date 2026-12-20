import React, { useEffect, useState } from 'react';
import { WordLookupResult } from '../types';
import { apiUrl } from '../utils/api';
import { X, BookmarkPlus, BookmarkCheck, Volume2, Sparkles, Loader2 } from 'lucide-react';

interface WordLookupModalProps {
  word: string;
  contextSentence: string;
  onClose: () => void;
  onSaveVocabulary: (item: WordLookupResult) => void;
  isSaved: boolean;
}

export const WordLookupModal: React.FC<WordLookupModalProps> = ({
  word,
  contextSentence,
  onClose,
  onSaveVocabulary,
  isSaved
}) => {
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<WordLookupResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    async function fetchLookup() {
      setLoading(true);
      setErrorMsg(null);
      setResult(null);
      try {
        const res = await fetch(apiUrl('/api/ai/word-lookup'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ word, contextSentence })
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to look up word.');
        }
        if (isMounted) {
          setResult(data);
        }
      } catch (err: any) {
        if (isMounted) {
          setErrorMsg(err?.message || 'Failed to look up word.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    fetchLookup();
    return () => {
      isMounted = false;
    };
  }, [word, contextSentence]);

  // Audio pronunciation simulation via SpeechSynthesis
  const speakFrench = (text: string) => {
    if ('speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'fr-FR';
      window.speechSynthesis.speak(utterance);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-lg w-full p-6 shadow-2xl relative">
        <button
          onClick={onClose}
          className="absolute top-5 right-5 p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-12">
            <Loader2 className="w-8 h-8 text-indigo-600 animate-spin mb-3" />
            <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
              Analyzing word "{word}" with Gemini AI...
            </p>
          </div>
        ) : result ? (
          <div>
            <div className="flex items-center gap-3 mb-4">
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
                {result.word}
              </h2>
              {result.ipa && (
                <span className="text-sm font-mono text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-1 rounded-lg">
                  {result.ipa}
                </span>
              )}
              <button
                onClick={() => speakFrench(result.word)}
                className="p-2 text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 rounded-xl transition-colors"
                title="Pronounce"
              >
                <Volume2 className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span className="bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded text-slate-700 dark:text-slate-300">
                  {result.partOfSpeech}
                </span>
                <span>·</span>
                <span>Lemma: <strong className="text-slate-800 dark:text-slate-200">{result.lemma}</strong></span>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Definition
                </h4>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {result.definition}
                </p>
              </div>

              {result.nuance && (
                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 p-4 rounded-2xl">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 mb-1 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    Contextual Nuance
                  </h4>
                  <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                    {result.nuance}
                  </p>
                </div>
              )}

              {result.exampleSentence && (
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Example Sentence
                  </h4>
                  <p className="text-sm italic text-slate-700 dark:text-slate-300">
                    "{result.exampleSentence}"
                  </p>
                </div>
              )}

              <div className="pt-4 flex items-center justify-end gap-3">
                <button
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                >
                  Close
                </button>
                <button
                  onClick={() => onSaveVocabulary(result)}
                  disabled={isSaved}
                  className={`px-5 py-2 text-xs font-semibold rounded-xl transition-colors flex items-center gap-2 ${
                    isSaved
                      ? 'bg-emerald-600 text-white cursor-default'
                      : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/30'
                  }`}
                >
                  {isSaved ? (
                    <>
                      <BookmarkCheck className="w-4 h-4" />
                      <span>Saved in Deck</span>
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="w-4 h-4" />
                      <span>Save to Vocabulary Deck</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-center text-sm text-slate-500 dark:text-slate-400 py-8">
            {errorMsg || 'Failed to load word details.'}
          </p>
        )}
      </div>
    </div>
  );
};
