import React, { useState } from 'react';
import { VocabularyItem } from '../types';
import { X, Trash2, Volume2, BookOpen, CheckCircle, RotateCw } from 'lucide-react';

interface VocabularyDeckProps {
  vocabulary: VocabularyItem[];
  onClose: () => void;
  onRemove: (id: string) => void;
  onToggleMastered: (id: string) => void;
}

export const VocabularyDeck: React.FC<VocabularyDeckProps> = ({
  vocabulary,
  onClose,
  onRemove,
  onToggleMastered
}) => {
  const [activeTab, setActiveTab] = useState<'list' | 'practice'>('list');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);

  const speakFrench = (text: string) => {
    if ('speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'fr-FR';
      window.speechSynthesis.speak(utterance);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full p-6 shadow-2xl relative flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              My French Vocabulary Deck ({vocabulary.length})
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-2 my-4">
          <button
            onClick={() => setActiveTab('list')}
            className={`px-4 py-2 text-xs font-semibold rounded-xl transition-colors ${
              activeTab === 'list'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            Vocabulary List
          </button>
          <button
            onClick={() => {
              setActiveTab('practice');
              setCurrentIndex(0);
              setShowAnswer(false);
            }}
            disabled={vocabulary.length === 0}
            className={`px-4 py-2 text-xs font-semibold rounded-xl transition-colors ${
              activeTab === 'practice'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-50'
            }`}
          >
            Flashcard Practice
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {vocabulary.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-center text-slate-400">
              <BookOpen className="w-10 h-10 mb-2 text-slate-300 dark:text-slate-700" />
              <p className="text-sm font-medium">Your vocabulary deck is empty.</p>
              <p className="text-xs text-slate-400 mt-1">
                Click any French word in the subtitles while watching videos to save it here.
              </p>
            </div>
          ) : activeTab === 'list' ? (
            <div className="space-y-3">
              {vocabulary.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 hover:border-indigo-500/50 transition-colors"
                >
                  <div className="flex items-start gap-3">
                    <button
                      onClick={() => speakFrench(item.word)}
                      className="p-2 text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 rounded-xl hover:bg-indigo-100 transition-colors mt-0.5"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-bold text-slate-900 dark:text-white">
                          {item.word}
                        </h4>
                        <span className="text-xs font-mono text-indigo-600 dark:text-indigo-400">
                          {item.ipa}
                        </span>
                        <span className="text-[10px] bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 px-1.5 py-0.5 rounded">
                          {item.partOfSpeech}
                        </span>
                      </div>
                      <p className="text-sm text-slate-700 dark:text-slate-300 mt-1">
                        {item.definition}
                      </p>
                      {item.exampleSentence && (
                        <p className="text-xs italic text-slate-500 dark:text-slate-400 mt-1">
                          "{item.exampleSentence}"
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onToggleMastered(item.id)}
                      className={`p-2 rounded-xl transition-colors ${
                        item.mastered
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-400 hover:text-slate-700'
                      }`}
                      title={item.mastered ? "Mastered" : "Mark as mastered"}
                    >
                      <CheckCircle className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => onRemove(item.id)}
                      className="p-2 text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                      title="Remove"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-full py-8">
              {vocabulary[currentIndex] && (
                <div className="w-full max-w-md bg-gradient-to-br from-indigo-50 to-violet-50 dark:from-indigo-950/40 dark:to-violet-950/40 border border-indigo-200 dark:border-indigo-900/50 rounded-3xl p-8 text-center shadow-lg">
                  <span className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 bg-indigo-100 dark:bg-indigo-900/60 px-3 py-1 rounded-full">
                    Flashcard {currentIndex + 1} of {vocabulary.length}
                  </span>

                  <h3 className="text-3xl font-bold text-slate-900 dark:text-white mt-6 mb-2">
                    {vocabulary[currentIndex].word}
                  </h3>
                  <p className="text-sm font-mono text-indigo-600 dark:text-indigo-400 mb-6">
                    {vocabulary[currentIndex].ipa}
                  </p>

                  <button
                    onClick={() => speakFrench(vocabulary[currentIndex].word)}
                    className="mx-auto mb-6 p-3 text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-800 rounded-2xl shadow-sm hover:scale-105 transition-transform flex items-center gap-2 text-xs font-semibold"
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>Listen Pronunciation</span>
                  </button>

                  {showAnswer ? (
                    <div className="bg-white/80 dark:bg-slate-900/80 p-5 rounded-2xl border border-indigo-100 dark:border-indigo-900 text-left mb-6 space-y-2 animate-fadeIn">
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        {vocabulary[currentIndex].definition}
                      </p>
                      {vocabulary[currentIndex].exampleSentence && (
                        <p className="text-xs italic text-slate-600 dark:text-slate-400">
                          "{vocabulary[currentIndex].exampleSentence}"
                        </p>
                      )}
                    </div>
                  ) : (
                    <button
                      onClick={() => setShowAnswer(true)}
                      className="w-full py-3 mb-6 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs rounded-xl shadow-md transition-colors"
                    >
                      Show Definition
                    </button>
                  )}

                  <div className="flex items-center justify-between gap-4">
                    <button
                      onClick={() => {
                        setShowAnswer(false);
                        setCurrentIndex((prev) => (prev > 0 ? prev - 1 : vocabulary.length - 1));
                      }}
                      className="px-4 py-2 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold shadow-sm hover:bg-slate-50 transition-colors"
                    >
                      Previous
                    </button>
                    <button
                      onClick={() => {
                        setShowAnswer(false);
                        setCurrentIndex((prev) => (prev < vocabulary.length - 1 ? prev + 1 : 0));
                      }}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold shadow-md transition-colors"
                    >
                      Next Card
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
