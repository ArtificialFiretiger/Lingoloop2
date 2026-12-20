import React, { useEffect, useState } from 'react';
import { QuizQuestion, SubtitleItem } from '../types';
import { apiUrl } from '../utils/api';
import { X, CheckCircle2, XCircle, Sparkles, Loader2, Award } from 'lucide-react';

interface QuizModalProps {
  videoTitle: string;
  summary: string;
  subtitles: SubtitleItem[];
  onClose: () => void;
}

export const QuizModal: React.FC<QuizModalProps> = ({ videoTitle, summary, subtitles, onClose }) => {
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    async function fetchQuiz() {
      setLoading(true);
      setErrorMsg(null);
      setQuestions([]);
      try {
        const res = await fetch(apiUrl('/api/ai/quiz'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoTitle,
            summary,
            subtitles: subtitles
              .filter((s) => s.french.trim() && s.english.trim())
              .slice(0, 500)
              .map((s) => ({ french: s.french, english: s.english })),
          })
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Could not generate quiz.');
        }
        if (isMounted) {
          setQuestions(Array.isArray(data) ? data : []);
        }
      } catch (err: any) {
        if (isMounted) {
          setErrorMsg(err?.message || 'Could not generate quiz.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    fetchQuiz();
    return () => {
      isMounted = false;
    };
  }, [videoTitle, summary, subtitles]);

  const handleSelect = (qId: number, optionIdx: number) => {
    if (submitted) return;
    setSelectedAnswers(prev => ({ ...prev, [qId]: optionIdx }));
  };

  const calculateScore = () => {
    let score = 0;
    questions.forEach(q => {
      if (selectedAnswers[q.id] === q.correctAnswerIndex) score++;
    });
    return score;
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full p-6 shadow-2xl relative flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Comprehension Quiz: {videoTitle}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-4 space-y-6">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16">
              <Loader2 className="w-8 h-8 text-indigo-600 animate-spin mb-3" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                Building French comprehension quiz from subtitles...
              </p>
            </div>
          ) : questions.length === 0 ? (
            <p className="text-center text-sm text-slate-500 dark:text-slate-400 py-8">
              {errorMsg || 'Could not generate quiz.'}
            </p>
          ) : (
            <div>
              {submitted && (
                <div className="bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-900 p-6 rounded-2xl mb-6 flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md">
                    <Award className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-bold text-lg text-slate-900 dark:text-white">
                      Quiz Completed!
                    </h3>
                    <p className="text-sm text-indigo-700 dark:text-indigo-300">
                      You scored {calculateScore()} out of {questions.length} correct.
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-6">
                {questions.map((q, idx) => {
                  const isCorrect = selectedAnswers[q.id] === q.correctAnswerIndex;
                  return (
                    <div
                      key={q.id}
                      className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-3"
                    >
                      <h4 className="font-semibold text-slate-900 dark:text-white text-sm">
                        {idx + 1}. {q.question}
                      </h4>

                      <div className="grid grid-cols-1 gap-2">
                        {q.options.map((opt, optIdx) => {
                          const isSelected = selectedAnswers[q.id] === optIdx;
                          let btnStyle = 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100';

                          if (submitted) {
                            if (optIdx === q.correctAnswerIndex) {
                              btnStyle = 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-semibold';
                            } else if (isSelected && !isCorrect) {
                              btnStyle = 'bg-red-50 dark:bg-red-950/60 border-red-500 text-red-900 dark:text-red-200';
                            }
                          } else if (isSelected) {
                            btnStyle = 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 text-indigo-900 dark:text-indigo-200 font-semibold';
                          }

                          return (
                            <button
                              key={optIdx}
                              onClick={() => handleSelect(q.id, optIdx)}
                              className={`w-full text-left px-4 py-3 rounded-xl border text-xs transition-colors flex items-center justify-between ${btnStyle}`}
                            >
                              <span>{opt}</span>
                              {submitted && optIdx === q.correctAnswerIndex && (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                              )}
                              {submitted && isSelected && !isCorrect && (
                                <XCircle className="w-4 h-4 text-red-600" />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {submitted && q.explanation && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 italic bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800 mt-2">
                          💡 <strong>Explanation:</strong> {q.explanation}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-6 flex items-center justify-end">
                {!submitted ? (
                  <button
                    onClick={() => setSubmitted(true)}
                    disabled={Object.keys(selectedAnswers).length < questions.length}
                    className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-xs rounded-xl shadow-md transition-colors"
                  >
                    Submit Answers
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      setSubmitted(false);
                      setSelectedAnswers({});
                    }}
                    className="px-6 py-2.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 text-slate-700 dark:text-slate-300 font-semibold text-xs rounded-xl transition-colors"
                  >
                    Retake Quiz
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
