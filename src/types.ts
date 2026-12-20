export interface Video {
  id: string;
  title: string;
  channel: string;
  duration: string;
  level: 'Débutant' | 'Intermédiaire' | 'Avancé' | 'Tous niveaux';
  thumbnail: string;
  description: string;
  tags: string[];
  hasCaptions?: boolean;
  addedAt?: string;
  subtitles?: SubtitleItem[];
  subtitleSource?: 'youtube-transcript' | 'imported' | null;
  subtitleLanguage?: string | null;
  summary?: string;
}

export interface KeyWord {
  word: string;
  definition: string;
  pos: string;
}

export interface SubtitleItem {
  id: number;
  startTime: number;
  endTime: number;
  french: string;
  english: string;
  keyWords?: KeyWord[];
  grammarNote?: string;
}

export type SubtitleErrorCode =
  | 'INVALID_ID'
  | 'BOT_BLOCKED'
  | 'DISABLED'
  | 'UNAVAILABLE'
  | 'NO_FRENCH'
  | 'RATE_LIMITED'
  | 'NETWORK';

export interface SubtitleResponse {
  subtitles: SubtitleItem[];
  summary: string;
  source?: 'youtube-transcript' | 'imported';
  language?: string;
  availableLanguages?: string[];
  translationPending?: boolean;
}

export interface WordLookupResult {
  word: string;
  lemma: string;
  ipa: string;
  partOfSpeech: string;
  definition: string;
  exampleSentence: string;
  nuance: string;
}

export interface VocabularyItem extends WordLookupResult {
  id: string;
  addedAt: string;
  mastered: boolean;
}

export interface QuizQuestion {
  id: number;
  question: string;
  options: string[];
  correctAnswerIndex: number;
  explanation: string;
}
