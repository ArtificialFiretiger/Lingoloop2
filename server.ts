import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs/promises';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import {
  YoutubeTranscript,
  YoutubeTranscriptDisabledError,
  YoutubeTranscriptNotAvailableError,
  YoutubeTranscriptNotAvailableLanguageError,
  YoutubeTranscriptTooManyRequestError,
  YoutubeTranscriptVideoUnavailableError,
} from 'youtube-transcript';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const LIBRARY_FILE = path.resolve(DATA_DIR, 'library.json');
const MAX_SUBTITLE_LINES = 5000;
const MAX_LINE_LENGTH = 2000;

const rawBasePath = (process.env.APP_BASE_PATH || '/lingo').trim();
const BASE_PATH =
  !rawBasePath || rawBasePath === '/'
    ? ''
    : `/${rawBasePath.replace(/^\/+|\/+$/g, '')}`;

const app = express();
app.use(express.json({ limit: '5mb' }));

const apiRouter = express.Router();

const TRANSLATE_USER_AGENT = 'CineFrancais/1.0 (https://www.artificialfiretiger.com/lingo/)';
const MINT_TRANSLATE_URL = 'https://translate.wmcloud.org/api/translate';
const MYMEMORY_TRANSLATE_URL = 'https://api.mymemory.translated.net/get';
const WIKTIONARY_DEF_URL = 'https://en.wiktionary.org/api/rest_v1/page/definition/';
const FR_WIKTIONARY_API_URL = 'https://fr.wiktionary.org/w/api.php';
const TRANSLATE_CHUNK_SIZE = 12;
const TRANSLATE_EMAIL = (process.env.TRANSLATE_EMAIL || '').trim();

interface SubtitleItem {
  id: number;
  startTime: number;
  endTime: number;
  french: string;
  english: string;
  keyWords?: Array<{ word: string; definition: string; pos: string }>;
  grammarNote?: string;
}

interface SavedVideo {
  id: string;
  title: string;
  channel: string;
  duration: string;
  level: 'Débutant' | 'Intermédiaire' | 'Avancé' | 'Tous niveaux';
  thumbnail: string;
  description: string;
  tags: string[];
  hasCaptions: boolean;
  addedAt: string;
  subtitles: SubtitleItem[];
  subtitleSource?: 'youtube-transcript' | 'imported' | null;
  subtitleLanguage?: string | null;
  summary?: string;
}

// Serialized atomic JSON file persistence for server-side library & subtitles
let writeQueue: Promise<void> = Promise.resolve();

async function ensureDataDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

async function readLibrary(): Promise<SavedVideo[]> {
  try {
    await ensureDataDir();
    const raw = await fs.readFile(LIBRARY_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is SavedVideo => Boolean(item && typeof item.id === 'string'));
  } catch (err: any) {
    if (err?.code === 'ENOENT') return [];
    console.warn('Could not read library file:', err?.message || err);
    return [];
  }
}

async function writeLibrary(videos: SavedVideo[]): Promise<void> {
  const op = async () => {
    await ensureDataDir();
    const tmpFile = `${LIBRARY_FILE}.tmp`;
    await fs.writeFile(tmpFile, JSON.stringify(videos, null, 2), 'utf-8');
    await fs.rename(tmpFile, LIBRARY_FILE);
  };
  writeQueue = writeQueue.then(op, op);
  await writeQueue;
}

function extractVideoId(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (/^[\w-]{11}$/.test(trimmed)) return trimmed;
  const patterns = [
    /(?:youtube\.com\/watch\?(?:.*&)?v=)([\w-]{11})/,
    /(?:youtu\.be\/)([\w-]{11})/,
    /(?:youtube\.com\/embed\/)([\w-]{11})/,
    /(?:youtube\.com\/shorts\/)([\w-]{11})/,
    /(?:youtube\.com\/live\/)([\w-]{11})/,
  ];
  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    if (match) return match[1];
  }
  return null;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/\s+/g, ' ')
    .trim();
}

function inferLevel(title: string, desc: string): SavedVideo['level'] {
  const combined = `${title} ${desc}`.toLowerCase();
  if (/\b(a1|a2|beginner|débutant|facile|easy|slow)\b/.test(combined)) return 'Débutant';
  if (/\b(c1|c2|avancé|advanced|documentaire|philosophie|débat)\b/.test(combined)) return 'Avancé';
  if (/\b(b1|b2|intermediate|intermédiaire|innerfrench|actualit)\b/.test(combined)) return 'Intermédiaire';
  return 'Tous niveaux';
}

function sanitizeSubtitles(raw: unknown): SubtitleItem[] {
  if (!Array.isArray(raw)) return [];
  const items: SubtitleItem[] = [];
  for (let i = 0; i < Math.min(raw.length, MAX_SUBTITLE_LINES); i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const french = typeof obj.french === 'string' ? obj.french.trim().slice(0, MAX_LINE_LENGTH) : '';
    if (!french) continue;
    const english = typeof obj.english === 'string' ? obj.english.trim().slice(0, MAX_LINE_LENGTH) : '';
    const startRaw = Number(obj.startTime);
    const endRaw = Number(obj.endTime);
    const startTime = Number.isFinite(startRaw) && startRaw >= 0 ? startRaw : items.length * 4;
    const endTime = Number.isFinite(endRaw) && endRaw > startTime ? endRaw : startTime + 3;
    const idRaw = Number(obj.id);
    items.push({
      id: Number.isInteger(idRaw) && idRaw > 0 ? idRaw : items.length + 1,
      startTime,
      endTime,
      french,
      english,
    });
  }
  return items;
}

async function fetchYoutubeOEmbed(videoId: string): Promise<{
  title: string;
  channel: string;
  thumbnail: string;
}> {
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${videoId}`
  )}&format=json`;
  const resp = await fetch(oembedUrl, { signal: AbortSignal.timeout(5000) });
  if (!resp.ok) {
    throw new Error('NOT_FOUND');
  }
  const meta = await resp.json();
  return {
    title: typeof meta.title === 'string' && meta.title.trim() ? meta.title.trim() : `YouTube Video (${videoId})`,
    channel: typeof meta.author_name === 'string' && meta.author_name.trim() ? meta.author_name.trim() : 'YouTube Creator',
    thumbnail:
      typeof meta.thumbnail_url === 'string' && meta.thumbnail_url.startsWith('https://')
        ? meta.thumbnail_url
        : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

/**
 * Inspect InnerTube player playabilityStatus solely to diagnose WHY
 * youtube-transcript failed (e.g. cloud IP bot-block vs truly disabled CC).
 */
async function diagnoseYoutubeFailure(videoId: string): Promise<{
  code: 'BOT_BLOCKED' | 'DISABLED' | 'UNAVAILABLE' | 'RATE_LIMITED';
  message: string;
}> {
  try {
    const resp = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
      },
      body: JSON.stringify({
        context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', hl: 'fr', gl: 'FR' } },
        videoId,
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!resp.ok) {
      return {
        code: 'UNAVAILABLE',
        message: `YouTube returned HTTP ${resp.status} while checking captions for this video.`,
      };
    }

    const data = await resp.json();
    const status = data?.playabilityStatus?.status;
    const reason = String(data?.playabilityStatus?.reason || '');

    if (status === 'LOGIN_REQUIRED' || /bot|sign in|connectez-vous/i.test(reason)) {
      return {
        code: 'BOT_BLOCKED',
        message:
          'YouTube is blocking automated caption extraction from this cloud server IP ("Sign in to confirm you\'re not a bot"). The video itself still plays with French CC in the player, and you can import a .json3, .srt, or .vtt subtitle file.',
      };
    }

    if (status === 'ERROR' || status === 'UNPLAYABLE') {
      return {
        code: 'UNAVAILABLE',
        message: reason || 'This YouTube video is unavailable or cannot be played.',
      };
    }

    const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (!Array.isArray(tracks) || tracks.length === 0) {
      return {
        code: 'DISABLED',
        message: 'Subtitles are disabled or unavailable for this YouTube video.',
      };
    }
  } catch {
    // Ignore diagnostic network errors
  }

  return {
    code: 'DISABLED',
    message: 'Subtitles could not be retrieved for this YouTube video via youtube-transcript.',
  };
}

function normalizeTranscriptToSeconds(
  rawTranscript: Array<{ text: string; offset: number; duration: number; lang?: string }>
): SubtitleItem[] {
  let isMilliseconds = false;

  if (rawTranscript.some((item) => !Number.isInteger(item.offset) || !Number.isInteger(item.duration))) {
    isMilliseconds = false;
  } else if (rawTranscript.length >= 2) {
    const gaps: number[] = [];
    for (let i = 1; i < Math.min(rawTranscript.length, 15); i++) {
      const gap = rawTranscript[i].offset - rawTranscript[i - 1].offset;
      if (gap > 0) gaps.push(gap);
    }
    gaps.sort((a, b) => a - b);
    const medianGap = gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)] : 0;
    isMilliseconds = medianGap > 100;
  } else if (rawTranscript.length === 1) {
    isMilliseconds = rawTranscript[0].duration >= 100 || rawTranscript[0].offset >= 1000;
  }

  const divisor = isMilliseconds ? 1000 : 1;

  return rawTranscript
    .map((item, index) => {
      const startTime = Math.max(0, Number(item.offset) / divisor);
      const duration = Math.max(0.5, Number(item.duration || (isMilliseconds ? 3000 : 3)) / divisor);
      return {
        id: index + 1,
        startTime,
        endTime: startTime + duration,
        french: decodeHtmlEntities(item.text || ''),
        english: '',
      };
    })
    .filter((item) => item.french.length > 0);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripHtmlToPlainText(html: string): string {
  const withoutBlocks = html
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ');
  const withoutTags = withoutBlocks.replace(/<[^>]*>/g, ' ');
  return decodeHtmlEntities(withoutTags).replace(/\s+([,.;:!?])/g, '$1');
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function translateWithMinT(
  content: string,
  format: 'text' | 'html',
  sourceLang = 'fr',
  targetLang = 'en'
): Promise<string> {
  const res = await fetchWithTimeout(
    MINT_TRANSLATE_URL,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': TRANSLATE_USER_AGENT,
      },
      body: JSON.stringify({
        source_language: sourceLang,
        target_language: targetLang,
        content,
        format,
      }),
    },
    18000
  );

  if (!res.ok) {
    throw new Error(`Free translator (Wikimedia MinT) returned HTTP ${res.status}.`);
  }
  const data = (await res.json().catch(() => null)) as { translation?: unknown } | null;
  if (!data || typeof data.translation !== 'string') {
    throw new Error('Unexpected response from free translator (Wikimedia MinT).');
  }
  return data.translation;
}

async function translateLineWithMyMemory(
  text: string,
  sourceLang = 'fr',
  targetLang = 'en'
): Promise<string> {
  const params = new URLSearchParams({
    q: text,
    langpair: `${sourceLang}|${targetLang}`,
  });
  if (TRANSLATE_EMAIL) {
    params.set('de', TRANSLATE_EMAIL);
  }

  const res = await fetchWithTimeout(
    `${MYMEMORY_TRANSLATE_URL}?${params.toString()}`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': TRANSLATE_USER_AGENT,
      },
    },
    12000
  );

  if (!res.ok) {
    throw new Error(`Free translator (MyMemory) returned HTTP ${res.status}.`);
  }
  const data = (await res.json().catch(() => null)) as {
    responseStatus?: number | string;
    responseData?: { translatedText?: unknown };
  } | null;
  const translated =
    typeof data?.responseData?.translatedText === 'string'
      ? decodeHtmlEntities(data.responseData.translatedText)
      : '';
  if (!translated || /MYMEMORY WARNING/i.test(translated)) {
    throw new Error('MyMemory could not translate this line right now.');
  }
  return translated;
}

async function translateSingleLineFree(
  text: string,
  sourceLang = 'fr',
  targetLang = 'en'
): Promise<{ translation: string; provider: string }> {
  const trimmed = text.trim();
  if (!trimmed) return { translation: '', provider: 'none' };

  try {
    const out = await translateWithMinT(trimmed, 'text', sourceLang, targetLang);
    return { translation: decodeHtmlEntities(out), provider: 'Wikimedia MinT' };
  } catch (mintErr) {
    try {
      const out = await translateLineWithMyMemory(trimmed, sourceLang, targetLang);
      return { translation: out, provider: 'MyMemory' };
    } catch {
      throw mintErr;
    }
  }
}

function extractMinTHtmlBatch(html: string, expectedCount: number): string[] | null {
  const results = new Array<string>(expectedCount).fill('');
  const matched = new Set<number>();
  const regex = /<p\b[^>]*\bid=["']l(\d+)["'][^>]*>([\s\S]*?)<\/p>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const idx = Number(match[1]);
    if (Number.isInteger(idx) && idx >= 0 && idx < expectedCount) {
      results[idx] = stripHtmlToPlainText(match[2]);
      matched.add(idx);
    }
  }
  if (matched.size === expectedCount) {
    return results;
  }

  // Fallback: match plain <p>...</p> tags in order if ids were stripped
  const plainMatches = Array.from(html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi));
  if (plainMatches.length === expectedCount) {
    return plainMatches.map((m) => stripHtmlToPlainText(m[1]));
  }
  return null;
}

async function translateLinesFree(
  frenchLines: string[]
): Promise<{ translations: string[]; summary: string; provider: string }> {
  if (frenchLines.length === 0) {
    return { translations: [], summary: '', provider: 'Wikimedia MinT' };
  }

  const batchLines = frenchLines.slice(0, 60).map((l) => l.slice(0, MAX_LINE_LENGTH).trim());
  const translations = new Array<string>(batchLines.length).fill('');
  const providersUsed = new Set<string>();

  if (batchLines.length === 1) {
    if (!batchLines[0]) {
      return { translations: [''], summary: '', provider: 'none' };
    }
    const single = await translateSingleLineFree(batchLines[0]);
    return {
      translations: [single.translation],
      summary: '',
      provider: single.provider,
    };
  }

  for (let start = 0; start < batchLines.length; start += TRANSLATE_CHUNK_SIZE) {
    const slice = batchLines.slice(start, start + TRANSLATE_CHUNK_SIZE);
    const nonEmptyIndices: number[] = [];
    const htmlParts: string[] = [];
    slice.forEach((line, localIdx) => {
      if (line) {
        htmlParts.push(`<p id="l${nonEmptyIndices.length}">${escapeHtml(line)}</p>`);
        nonEmptyIndices.push(localIdx);
      }
    });

    if (nonEmptyIndices.length === 0) continue;

    let chunkSucceeded = false;
    try {
      const translatedHtml = await translateWithMinT(htmlParts.join(''), 'html', 'fr', 'en');
      const extracted = extractMinTHtmlBatch(translatedHtml, nonEmptyIndices.length);
      if (extracted) {
        nonEmptyIndices.forEach((localIdx, pos) => {
          translations[start + localIdx] = extracted[pos];
        });
        providersUsed.add('Wikimedia MinT');
        chunkSucceeded = true;
      }
    } catch {
      // Fall back to line-by-line translation below
    }

    if (!chunkSucceeded) {
      for (const localIdx of nonEmptyIndices) {
        const single = await translateSingleLineFree(slice[localIdx]);
        translations[start + localIdx] = single.translation;
        providersUsed.add(single.provider);
      }
    }
  }

  return {
    translations,
    summary: '',
    provider: Array.from(providersUsed).join(', ') || 'Wikimedia MinT',
  };
}

interface WiktionaryParsedEntry {
  partOfSpeech: string;
  definition: string;
  exampleSentence: string;
  isFormOf: boolean;
  formNote: string;
  lemmaTarget: string | null;
}

function extractFormOfTarget(rawHtml: string, plainDef: string): string | null {
  // Primary: Wiktionary wraps the target lemma inside <span class="form-of-definition-link">...<a title="LEMMA">
  const linkSpanMatch = rawHtml.match(
    /class=["'][^"']*form-of-definition-link[^"']*["'][^>]*>[\s\S]*?<a\b[^>]*title=["']([^"'#]+)(?:#[^"']*)?["'][^>]*>/i
  );
  if (linkSpanMatch && linkSpanMatch[1].trim()) {
    const candidate = decodeHtmlEntities(linkSpanMatch[1]).replace(/\s*\([^)]*\)\s*$/, '').trim();
    if (candidate && !/^Appendix:/i.test(candidate)) {
      return candidate;
    }
  }

  // Fallback: plain-text gloss pattern such as "past participle of évoquer"
  const plainMatch = plainDef.match(
    /\b(?:past participle|present participle|plural|feminine|masculine|inflection|singular|imperative|subjunctive|indicative|conditional|imperfect|future|participle|form|variant|alternative spelling|alternative form|short form|apocopic form|contraction)\s+of\s+([\p{L}\p{N}'’-]+)/iu
  );
  if (plainMatch && plainMatch[1].trim()) {
    return plainMatch[1].trim().replace(/[,.;:!?]+$/, '');
  }
  return null;
}

function isFormOfDefinition(rawHtml: string, plainDef: string): boolean {
  if (/form-of-definition/i.test(rawHtml)) return true;
  return /\b(?:past participle|present participle|plural|feminine|masculine|inflection|singular|imperative|subjunctive|indicative|conditional|imperfect|future|participle|form|contraction)\s+of\s+/i.test(
    plainDef
  );
}

function extractShortFormNote(rawHtml: string, fallbackPlain: string): string {
  // Extract just the first concise form-of span so long <ol> verb tables stay readable
  const spanMatch = rawHtml.match(
    /<span\b[^>]*class=["'][^"']*form-of-definition[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
  );
  const candidate = spanMatch ? stripHtmlToPlainText(spanMatch[1]) : fallbackPlain;
  return candidate.replace(/:\s*$/, '').slice(0, 140).trim();
}

function extractExampleFromDefs(defs: Array<Record<string, unknown>>): string {
  for (const d of defs) {
    const parsedExamples = Array.isArray(d?.parsedExamples)
      ? (d.parsedExamples as Array<Record<string, unknown>>)
      : [];
    if (parsedExamples.length > 0) {
      const ex = parsedExamples[0];
      const exText = typeof ex?.example === 'string' ? stripHtmlToPlainText(ex.example) : '';
      const exTrans =
        typeof ex?.translation === 'string' ? stripHtmlToPlainText(ex.translation) : '';
      if (exText) {
        return exTrans ? `${exText} — ${exTrans}` : exText;
      }
    }
    const rawExamples = Array.isArray(d?.examples) ? d.examples : [];
    if (rawExamples.length > 0 && typeof rawExamples[0] === 'string') {
      return stripHtmlToPlainText(rawExamples[0]);
    }
  }
  return '';
}

async function fetchWiktionaryEntry(word: string): Promise<WiktionaryParsedEntry | null> {
  const res = await fetchWithTimeout(
    `${WIKTIONARY_DEF_URL}${encodeURIComponent(word)}`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': TRANSLATE_USER_AGENT,
      },
    },
    10000
  );
  if (!res.ok) return null;

  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const frEntries = Array.isArray(data?.fr) ? (data!.fr as Array<Record<string, unknown>>) : [];
  if (frEntries.length === 0) return null;

  let firstFormOf: WiktionaryParsedEntry | null = null;
  const realPosCandidates: string[] = [];
  const realDefCandidates: string[] = [];
  let realExample = '';

  for (const entry of frEntries) {
    const pos =
      typeof entry?.partOfSpeech === 'string' && entry.partOfSpeech.trim()
        ? entry.partOfSpeech.trim()
        : 'Word';
    const defs = Array.isArray(entry?.definitions)
      ? (entry.definitions as Array<Record<string, unknown>>)
      : [];
    if (defs.length === 0) continue;

    const realDefsForEntry: string[] = [];
    for (const d of defs) {
      const rawHtml = typeof d?.definition === 'string' ? d.definition : '';
      if (!rawHtml) continue;
      const plain = stripHtmlToPlainText(rawHtml);
      if (!plain) continue;

      if (isFormOfDefinition(rawHtml, plain)) {
        if (!firstFormOf) {
          const target = extractFormOfTarget(rawHtml, plain);
          firstFormOf = {
            partOfSpeech: pos,
            definition: plain,
            exampleSentence: extractExampleFromDefs(defs),
            isFormOf: true,
            formNote: extractShortFormNote(rawHtml, plain),
            lemmaTarget: target,
          };
        }
      } else if (realDefsForEntry.length < 3) {
        realDefsForEntry.push(plain);
      }
    }

    if (realDefsForEntry.length > 0 && realDefCandidates.length < 3) {
      realPosCandidates.push(pos);
      for (const r of realDefsForEntry) {
        if (realDefCandidates.length < 3 && !realDefCandidates.includes(r)) {
          realDefCandidates.push(r);
        }
      }
      if (!realExample) {
        realExample = extractExampleFromDefs(defs);
      }
    }
  }

  if (realDefCandidates.length > 0) {
    return {
      partOfSpeech: realPosCandidates[0] || 'Word',
      definition: realDefCandidates.join('; '),
      exampleSentence: realExample,
      isFormOf: false,
      formNote: '',
      lemmaTarget: null,
    };
  }

  return firstFormOf;
}

function stripFrenchElision(word: string): string | null {
  const match = word.match(/^(?:jusqu|lorsqu|puisqu|qu|[ldjnmtsc])['’](.+)$/i);
  if (!match) return null;
  const rest = match[1].trim();
  return rest.length >= 2 ? rest : null;
}

async function resolveWiktionaryWithLemma(
  initialWord: string
): Promise<{
  entry: WiktionaryParsedEntry | null;
  resolvedTerm: string;
  originalLookupTerm: string;
  formNotes: string[];
}> {
  const normalized = initialWord.trim();
  const lower = normalized.toLowerCase();

  let startTerm = normalized;
  let entry = await fetchWiktionaryEntry(normalized);
  if (!entry && lower !== normalized) {
    entry = await fetchWiktionaryEntry(lower);
    startTerm = lower;
  }
  if (!entry) {
    const stripped = stripFrenchElision(lower);
    if (stripped) {
      entry = await fetchWiktionaryEntry(stripped);
      if (entry) {
        startTerm = stripped;
      }
    }
  }

  if (!entry) {
    return { entry: null, resolvedTerm: lower, originalLookupTerm: startTerm, formNotes: [] };
  }

  const visited = new Set<string>([startTerm.toLowerCase()]);
  const formNotes: string[] = [];
  let currentTerm = startTerm;
  let currentEntry = entry;
  let lastExample = entry.exampleSentence;

  for (let hop = 0; hop < 3; hop++) {
    if (!currentEntry.isFormOf || !currentEntry.lemmaTarget) break;
    const nextLemma = currentEntry.lemmaTarget.trim();
    const nextKey = nextLemma.toLowerCase();
    if (!nextLemma || visited.has(nextKey)) break;

    if (currentEntry.formNote) {
      formNotes.push(currentEntry.formNote);
    }
    visited.add(nextKey);

    const nextEntry = await fetchWiktionaryEntry(nextLemma);
    if (!nextEntry) {
      // Target lemma page missing; keep pointer so caller can translate the lemma itself
      return {
        entry: currentEntry,
        resolvedTerm: nextLemma,
        originalLookupTerm: startTerm,
        formNotes,
      };
    }

    currentTerm = nextLemma;
    currentEntry = nextEntry;
    if (!lastExample && nextEntry.exampleSentence) {
      lastExample = nextEntry.exampleSentence;
    }
  }

  if (!currentEntry.exampleSentence && lastExample) {
    currentEntry = { ...currentEntry, exampleSentence: lastExample };
  }

  return {
    entry: currentEntry,
    resolvedTerm: currentTerm,
    originalLookupTerm: startTerm,
    formNotes,
  };
}

async function fetchFrenchWiktionaryIpa(word: string): Promise<string> {
  const params = new URLSearchParams({
    action: 'query',
    prop: 'revisions',
    rvprop: 'content',
    rvslots: 'main',
    format: 'json',
    titles: word,
  });

  try {
    const res = await fetchWithTimeout(
      `${FR_WIKTIONARY_API_URL}?${params.toString()}`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': TRANSLATE_USER_AGENT,
        },
      },
      8000
    );
    if (!res.ok) return '';
    const data = (await res.json().catch(() => null)) as {
      query?: { pages?: Record<string, { revisions?: Array<{ slots?: { main?: { '*'?: string } } }> }> };
    } | null;
    const pages = data?.query?.pages;
    if (!pages) return '';
    const firstPage = Object.values(pages)[0];
    const wikitext = firstPage?.revisions?.[0]?.slots?.main?.['*'] || '';
    const pronMatch = wikitext.match(/\{\{pron\|([^|}]+)\|fr(?:[|}])/i);
    if (pronMatch && pronMatch[1].trim()) {
      return `/${pronMatch[1].trim()}/`;
    }
  } catch {
    // Optional IPA enrichment
  }
  return '';
}

function buildFallbackQuizFromSubtitles(
  subtitles: Array<{ french: string; english: string }>
): Array<{
  id: number;
  question: string;
  options: string[];
  correctAnswerIndex: number;
  explanation: string;
}> {
  const usable = subtitles.filter(
    (s) =>
      typeof s?.french === 'string' &&
      s.french.trim().length >= 6 &&
      typeof s?.english === 'string' &&
      s.english.trim().length >= 3
  );
  const uniqueByEnglish = new Map<string, { french: string; english: string }>();
  for (const line of usable) {
    const key = line.english.trim().toLowerCase();
    if (!uniqueByEnglish.has(key)) {
      uniqueByEnglish.set(key, { french: line.french.trim(), english: line.english.trim() });
    }
  }
  const pool = Array.from(uniqueByEnglish.values());
  if (pool.length < 4) return [];

  const questionCount = Math.min(3, pool.length);
  const step = Math.max(1, Math.floor(pool.length / questionCount));
  const pickedIndices: number[] = [];
  for (let i = 0; i < questionCount; i++) {
    pickedIndices.push((i * step) % pool.length);
  }

  return pickedIndices.map((targetIdx, qIndex) => {
    const target = pool[targetIdx];
    const distractors: string[] = [];
    for (let offset = 1; offset < pool.length && distractors.length < 3; offset++) {
      const candidate = pool[(targetIdx + offset) % pool.length].english;
      if (candidate.toLowerCase() !== target.english.toLowerCase() && !distractors.includes(candidate)) {
        distractors.push(candidate);
      }
    }
    const options = [target.english, ...distractors];
    // Deterministic rotation so the correct answer isn't always first
    const shift = (targetIdx + qIndex) % options.length;
    const rotated = [...options.slice(shift), ...options.slice(0, shift)];
    return {
      id: qIndex + 1,
      question: `Que signifie « ${target.french} » ?`,
      options: rotated,
      correctAnswerIndex: rotated.indexOf(target.english),
      explanation: `« ${target.french} » translates to "${target.english}".`,
    };
  });
}

// ---------- Server-Side Library & Subtitles Persistence API ----------

apiRouter.get('/library', async (_req, res) => {
  const videos = await readLibrary();
  return res.json({ videos });
});

apiRouter.post('/library/videos', async (req, res) => {
  const videoId = extractVideoId(req.body?.videoId ?? req.body?.url);
  if (!videoId) {
    return res.status(400).json({ error: 'Please provide a valid YouTube URL or 11-character video ID.' });
  }

  const videos = await readLibrary();
  const existing = videos.find((v) => v.id === videoId);
  if (existing) {
    return res.json({ video: existing, videos });
  }

  let title = `YouTube Video (${videoId})`;
  let channel = 'YouTube Creator';
  let thumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  try {
    const meta = await fetchYoutubeOEmbed(videoId);
    title = meta.title;
    channel = meta.channel;
    thumbnail = meta.thumbnail;
  } catch (err: any) {
    if (err?.message === 'NOT_FOUND') {
      return res.status(404).json({
        error: 'This YouTube video was not found or cannot be embedded.',
      });
    }
    return res.status(502).json({ error: 'Could not verify video metadata from YouTube.' });
  }

  const newVideo: SavedVideo = {
    id: videoId,
    title,
    channel,
    duration: '—',
    level: inferLevel(title, ''),
    thumbnail,
    description: `Saved from ${channel}.`,
    tags: ['YouTube', 'Français'],
    hasCaptions: true,
    addedAt: new Date().toISOString(),
    subtitles: [],
    subtitleSource: null,
    subtitleLanguage: null,
    summary: `Saved from ${channel}.`,
  };

  const nextVideos = [newVideo, ...videos];
  await writeLibrary(nextVideos);
  return res.status(201).json({ video: newVideo, videos: nextVideos });
});

apiRouter.delete('/library/videos/:videoId', async (req, res) => {
  const videoId = extractVideoId(req.params.videoId);
  if (!videoId) {
    return res.status(400).json({ error: 'Invalid YouTube video ID.' });
  }

  const videos = await readLibrary();
  const nextVideos = videos.filter((v) => v.id !== videoId);
  await writeLibrary(nextVideos);
  return res.json({ videos: nextVideos });
});

apiRouter.put('/library/videos/:videoId/subtitles', async (req, res) => {
  const videoId = extractVideoId(req.params.videoId);
  if (!videoId) {
    return res.status(400).json({ error: 'Invalid YouTube video ID.' });
  }

  const subtitles = sanitizeSubtitles(req.body?.subtitles);
  if (subtitles.length === 0) {
    return res.status(400).json({ error: 'Subtitles list cannot be empty.' });
  }

  const rawSource = req.body?.subtitleSource ?? req.body?.source;
  const source: 'youtube-transcript' | 'imported' =
    rawSource === 'youtube-transcript' ? 'youtube-transcript' : 'imported';
  const rawLanguage = req.body?.subtitleLanguage ?? req.body?.language;
  const language =
    typeof rawLanguage === 'string' && rawLanguage.trim()
      ? rawLanguage.trim().slice(0, 20)
      : 'fr';
  const summary =
    typeof req.body?.summary === 'string' && req.body.summary.trim()
      ? req.body.summary.trim().slice(0, 1000)
      : `Saved ${subtitles.length} caption segments.`;

  const videos = await readLibrary();
  const idx = videos.findIndex((v) => v.id === videoId);
  if (idx === -1) {
    return res.status(404).json({ error: 'Video not found in your saved library.' });
  }

  const updated: SavedVideo = {
    ...videos[idx],
    subtitles,
    subtitleSource: source,
    subtitleLanguage: language,
    summary,
  };
  videos[idx] = updated;
  await writeLibrary(videos);
  return res.json({ video: updated, videos });
});

const ALLOWED_LEVELS = new Set<SavedVideo['level']>([
  'Débutant',
  'Intermédiaire',
  'Avancé',
  'Tous niveaux',
]);
const MAX_IMPORT_VIDEOS = 200;

function sanitizeImportedVideo(raw: unknown): SavedVideo | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const videoId = extractVideoId(obj.id ?? obj.youtubeUrl ?? obj.url);
  if (!videoId) return null;

  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim().slice(0, 200)
      : `YouTube Video (${videoId})`;
  const channel =
    typeof obj.channel === 'string' && obj.channel.trim()
      ? obj.channel.trim().slice(0, 120)
      : 'YouTube Creator';
  const duration =
    typeof obj.duration === 'string' && obj.duration.trim()
      ? obj.duration.trim().slice(0, 20)
      : '—';
  const level: SavedVideo['level'] =
    typeof obj.level === 'string' && ALLOWED_LEVELS.has(obj.level as SavedVideo['level'])
      ? (obj.level as SavedVideo['level'])
      : inferLevel(title, '');
  const thumbnail =
    typeof obj.thumbnail === 'string' && obj.thumbnail.startsWith('https://')
      ? obj.thumbnail.trim().slice(0, 500)
      : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  const description =
    typeof obj.description === 'string' && obj.description.trim()
      ? obj.description.trim().slice(0, 1000)
      : `Saved from ${channel}.`;
  const tags = Array.isArray(obj.tags)
    ? obj.tags
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 40))
        .slice(0, 10)
    : ['YouTube', 'Français'];

  const subtitles = sanitizeSubtitles(obj.subtitles);
  const rawSource = obj.subtitleSource ?? obj.source;
  const subtitleSource: SavedVideo['subtitleSource'] =
    subtitles.length > 0
      ? rawSource === 'youtube-transcript'
        ? 'youtube-transcript'
        : 'imported'
      : null;
  const rawLang = obj.subtitleLanguage ?? obj.language;
  const subtitleLanguage =
    subtitles.length > 0
      ? typeof rawLang === 'string' && rawLang.trim()
        ? rawLang.trim().slice(0, 20)
        : 'fr'
      : null;
  const summary =
    typeof obj.summary === 'string' && obj.summary.trim()
      ? obj.summary.trim().slice(0, 1000)
      : subtitles.length > 0
        ? `Imported ${subtitles.length} caption segments.`
        : description;
  const addedAt =
    typeof obj.addedAt === 'string' && obj.addedAt.trim() && !Number.isNaN(Date.parse(obj.addedAt))
      ? new Date(obj.addedAt).toISOString()
      : new Date().toISOString();

  return {
    id: videoId,
    title,
    channel,
    duration,
    level,
    thumbnail,
    description,
    tags: tags.length > 0 ? tags : ['YouTube', 'Français'],
    hasCaptions: typeof obj.hasCaptions === 'boolean' ? obj.hasCaptions : true,
    addedAt,
    subtitles,
    subtitleSource,
    subtitleLanguage,
    summary,
  };
}

apiRouter.post('/library/import', async (req, res) => {
  const rawList = Array.isArray(req.body?.videos)
    ? req.body.videos
    : Array.isArray(req.body)
      ? req.body
      : null;
  if (!rawList || rawList.length === 0) {
    return res.status(400).json({ error: 'Provide a non-empty list of videos to import.' });
  }
  if (rawList.length > MAX_IMPORT_VIDEOS) {
    return res
      .status(400)
      .json({ error: `Import limit is ${MAX_IMPORT_VIDEOS} videos per file.` });
  }

  const mode: 'merge' | 'replace' = req.body?.mode === 'replace' ? 'replace' : 'merge';

  const deduped = new Map<string, SavedVideo>();
  let skippedCount = 0;
  for (const entry of rawList) {
    const clean = sanitizeImportedVideo(entry);
    if (!clean) {
      skippedCount++;
      continue;
    }
    deduped.set(clean.id, clean);
  }

  if (deduped.size === 0) {
    return res
      .status(400)
      .json({ error: 'No valid YouTube videos were found in the import file.' });
  }

  let importedCount = 0;
  let updatedCount = 0;
  let nextVideos: SavedVideo[];

  if (mode === 'replace') {
    nextVideos = Array.from(deduped.values());
    importedCount = nextVideos.length;
  } else {
    const existing = await readLibrary();
    const existingById = new Map<string, number>();
    nextVideos = existing.map((v, i) => {
      existingById.set(v.id, i);
      return v;
    });

    const newlyAdded: SavedVideo[] = [];
    for (const incoming of deduped.values()) {
      const idx = existingById.get(incoming.id);
      if (idx === undefined) {
        newlyAdded.push(incoming);
        importedCount++;
      } else {
        const prev = nextVideos[idx];
        nextVideos[idx] = {
          ...prev,
          title: incoming.title || prev.title,
          channel: incoming.channel || prev.channel,
          level: incoming.level || prev.level,
          thumbnail: incoming.thumbnail || prev.thumbnail,
          description: incoming.description || prev.description,
          subtitles: incoming.subtitles.length > 0 ? incoming.subtitles : prev.subtitles,
          subtitleSource:
            incoming.subtitles.length > 0 ? incoming.subtitleSource : prev.subtitleSource,
          subtitleLanguage:
            incoming.subtitles.length > 0 ? incoming.subtitleLanguage : prev.subtitleLanguage,
          summary: incoming.subtitles.length > 0 ? incoming.summary : prev.summary,
        };
        updatedCount++;
      }
    }
    nextVideos = [...newlyAdded, ...nextVideos];
  }

  await writeLibrary(nextVideos);
  return res.json({ importedCount, updatedCount, skippedCount, videos: nextVideos });
});

// Fetch real YouTube metadata via oEmbed when pasting a custom URL
apiRouter.get('/videos/meta', async (req, res) => {
  const videoId = extractVideoId(req.query.id);
  if (!videoId) {
    return res.status(400).json({ error: 'Invalid YouTube URL or 11-character video ID.' });
  }

  try {
    const meta = await fetchYoutubeOEmbed(videoId);
    return res.json({
      id: videoId,
      title: meta.title,
      channel: meta.channel,
      duration: '—',
      level: inferLevel(meta.title, ''),
      thumbnail: meta.thumbnail,
      description: `Loaded from YouTube (${meta.channel}).`,
      tags: ['YouTube', 'Français'],
      hasCaptions: true,
    });
  } catch (err: any) {
    if (err?.message === 'NOT_FOUND') {
      return res.status(404).json({
        error: 'This YouTube video was not found or cannot be embedded.',
      });
    }
    return res.status(502).json({ error: 'Could not verify video metadata from YouTube.' });
  }
});

// Fetch subtitles strictly via youtube-transcript (NO AI fallback for subtitles!)
apiRouter.post('/videos/subtitles', async (req, res) => {
  const videoId = extractVideoId(req.body?.videoId);
  if (!videoId) {
    return res.status(400).json({
      errorCode: 'INVALID_ID',
      error: 'Invalid YouTube video ID. Expected an 11-character YouTube ID or valid YouTube URL.',
    });
  }

  let rawTranscript: Array<{ text: string; offset: number; duration: number; lang?: string }> = [];
  let selectedLang = 'fr';
  let availableLanguages: string[] = [];

  try {
    try {
      rawTranscript = await YoutubeTranscript.fetchTranscript(videoId, { lang: 'fr' });
      selectedLang = 'fr';
    } catch (err: any) {
      if (err instanceof YoutubeTranscriptNotAvailableLanguageError) {
        const match = String(err.message || '').match(/Available languages:\s*(.+)$/i);
        availableLanguages = match
          ? match[1].split(',').map((l) => l.trim()).filter(Boolean)
          : [];
        const frenchVariant = availableLanguages.find((l) => /^fr(-|_|$)/i.test(l));
        if (frenchVariant) {
          rawTranscript = await YoutubeTranscript.fetchTranscript(videoId, { lang: frenchVariant });
          selectedLang = frenchVariant;
        } else {
          rawTranscript = await YoutubeTranscript.fetchTranscript(videoId);
          selectedLang = rawTranscript[0]?.lang || availableLanguages[0] || 'auto';
        }
      } else {
        throw err;
      }
    }
  } catch (err: any) {
    if (err instanceof YoutubeTranscriptTooManyRequestError) {
      return res.status(429).json({
        errorCode: 'RATE_LIMITED',
        error: 'YouTube temporarily rate-limited transcript requests. Please wait a moment and try again.',
      });
    }

    if (err instanceof YoutubeTranscriptVideoUnavailableError) {
      return res.status(404).json({
        errorCode: 'UNAVAILABLE',
        error: 'This YouTube video is unavailable, private, or removed.',
      });
    }

    if (
      err instanceof YoutubeTranscriptDisabledError ||
      err instanceof YoutubeTranscriptNotAvailableError
    ) {
      const diag = await diagnoseYoutubeFailure(videoId);
      const httpStatus = diag.code === 'BOT_BLOCKED' ? 503 : 422;
      return res.status(httpStatus).json({
        errorCode: diag.code,
        error: diag.message,
        availableLanguages,
      });
    }

    return res.status(502).json({
      errorCode: 'NETWORK',
      error: err?.message || 'Failed to fetch captions via youtube-transcript.',
    });
  }

  const subtitles = normalizeTranscriptToSeconds(rawTranscript);
  if (subtitles.length === 0) {
    return res.status(422).json({
      errorCode: 'DISABLED',
      error: 'YouTube returned an empty transcript for this video.',
    });
  }

  const summary = `Loaded ${subtitles.length} caption segments via youtube-transcript (${selectedLang}). Translate snippets on demand.`;

  // Persist fetched subtitles into the saved library if the video is saved server-side
  const videos = await readLibrary();
  const idx = videos.findIndex((v) => v.id === videoId);
  if (idx !== -1) {
    videos[idx] = {
      ...videos[idx],
      subtitles,
      subtitleSource: 'youtube-transcript',
      subtitleLanguage: selectedLang,
      summary,
    };
    await writeLibrary(videos);
  }

  return res.json({
    subtitles,
    summary,
    source: 'youtube-transcript',
    language: selectedLang,
    availableLanguages,
  });
});

// Safely fetch a user-copied YouTube timedtext URL (json3 or XML)
apiRouter.post('/videos/timedtext-url', async (req, res) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  if (!rawUrl) {
    return res.status(400).json({ error: 'A YouTube timedtext URL is required.' });
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return res.status(400).json({ error: 'Invalid URL format.' });
  }

  const allowedHosts = new Set(['www.youtube.com', 'youtube.com']);
  if (
    parsed.protocol !== 'https:' ||
    !allowedHosts.has(parsed.hostname) ||
    parsed.pathname !== '/api/timedtext'
  ) {
    return res.status(400).json({
      error: 'Only HTTPS https://www.youtube.com/api/timedtext?... URLs are accepted.',
    });
  }

  try {
    const resp = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'error',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'application/json, text/xml, */*',
      },
      signal: AbortSignal.timeout(6000),
    });

    if (!resp.ok) {
      return res.status(502).json({
        error: `YouTube returned HTTP ${resp.status}. Signed timedtext URLs expire quickly—try toggling CC again or pasting the Response JSON3 directly.`,
      });
    }

    const contentLength = Number(resp.headers.get('content-length') || 0);
    if (contentLength > 2 * 1024 * 1024) {
      return res.status(413).json({ error: 'Subtitle response exceeds 2 MB limit.' });
    }

    const body = await resp.text();
    if (body.length > 2 * 1024 * 1024) {
      return res.status(413).json({ error: 'Subtitle response exceeds 2 MB limit.' });
    }

    if (!body.trim()) {
      return res.status(422).json({
        error:
          'YouTube returned an empty response for that timedtext URL (likely expired or tied to your browser session). In DevTools, click the timedtext request → Response tab, copy the JSON3 text, and paste it here directly.',
      });
    }

    return res.json({ raw: body });
  } catch (err: any) {
    return res.status(502).json({
      error:
        err?.message ||
        'Could not fetch that timedtext URL. Try copying the Response JSON3 body directly from DevTools instead.',
    });
  }
});

// Translate a batch of real subtitle lines via free public translation site (Wikimedia MinT / MyMemory)
apiRouter.post('/ai/translate', async (req, res) => {
  const lines = req.body?.lines;
  if (!Array.isArray(lines) || lines.length === 0) {
    return res.status(400).json({ error: 'Expected a non-empty array of subtitle lines.' });
  }

  const sanitized = lines.slice(0, 60).map((l) => String(l || '').trim());
  try {
    const result = await translateLinesFree(sanitized);
    return res.json(result);
  } catch (err: any) {
    return res.status(502).json({
      error:
        err?.message ||
        'Free translation service is temporarily unavailable. Please try again.',
    });
  }
});

// Word lookup via Wiktionary (follows inflections to base lemma) with free translation fallback
apiRouter.post('/ai/word-lookup', async (req, res) => {
  const word = typeof req.body?.word === 'string' ? req.body.word.trim().slice(0, 80) : '';
  const contextSentence =
    typeof req.body?.contextSentence === 'string'
      ? req.body.contextSentence.trim().slice(0, MAX_LINE_LENGTH)
      : '';
  if (!word) {
    return res.status(400).json({ error: 'A French word is required.' });
  }

  const normalized = word.replace(/^[^\p{L}\p{N}'’-]+|[^\p{L}\p{N}'’-]+$/gu, '') || word;

  try {
    const resolved = await resolveWiktionaryWithLemma(normalized);
    const { entry, resolvedTerm, originalLookupTerm, formNotes } = resolved;

    let ipa = (await fetchFrenchWiktionaryIpa(originalLookupTerm)) || '';
    if (!ipa && resolvedTerm.toLowerCase() !== originalLookupTerm.toLowerCase()) {
      ipa = (await fetchFrenchWiktionaryIpa(resolvedTerm)) || '';
    }

    if (entry && !entry.isFormOf) {
      let exampleSentence = entry.exampleSentence;
      if (!exampleSentence && contextSentence) {
        try {
          const ctxTrans = await translateSingleLineFree(contextSentence);
          exampleSentence = ctxTrans.translation
            ? `${contextSentence} — ${ctxTrans.translation}`
            : contextSentence;
        } catch {
          exampleSentence = contextSentence;
        }
      }
      const nuance =
        formNotes.length > 0
          ? `${formNotes.join(' → ')}. Source: Wiktionary.`
          : 'Source: Wiktionary (free dictionary).';
      return res.json({
        word: normalized,
        lemma: resolvedTerm.toLowerCase(),
        ipa,
        partOfSpeech: entry.partOfSpeech,
        definition: entry.definition,
        exampleSentence,
        nuance,
      });
    }

    // Fallback: free machine translation (if Wiktionary had no entry or only an unresolved form-of)
    const termToTranslate = resolvedTerm || normalized;
    const wordTrans = await translateSingleLineFree(termToTranslate);
    let exampleSentence = '';
    if (contextSentence) {
      try {
        const ctxTrans = await translateSingleLineFree(contextSentence);
        exampleSentence = ctxTrans.translation
          ? `${contextSentence} — ${ctxTrans.translation}`
          : contextSentence;
      } catch {
        exampleSentence = contextSentence;
      }
    }

    const nuance =
      formNotes.length > 0
        ? `${formNotes.join(' → ')}. Definition translated via ${wordTrans.provider}.`
        : `Translated via ${wordTrans.provider} (no exact Wiktionary entry found for this form).`;

    return res.json({
      word: normalized,
      lemma: termToTranslate.toLowerCase(),
      ipa,
      partOfSpeech: entry?.partOfSpeech || 'Term',
      definition: wordTrans.translation || termToTranslate,
      exampleSentence,
      nuance,
    });
  } catch (err: any) {
    return res.status(502).json({
      error: err?.message || 'Could not look up this word right now. Please try again.',
    });
  }
});

// Build comprehension quiz directly from translated subtitle lines (no Gemini required)
apiRouter.post('/ai/quiz', async (req, res) => {
  const rawSubtitles = Array.isArray(req.body?.subtitles) ? req.body.subtitles : [];
  const sanitizedSubs: Array<{ french: string; english: string }> = rawSubtitles
    .slice(0, 500)
    .map((s: any) => ({
      french: typeof s?.french === 'string' ? s.french.trim().slice(0, MAX_LINE_LENGTH) : '',
      english: typeof s?.english === 'string' ? s.english.trim().slice(0, MAX_LINE_LENGTH) : '',
    }))
    .filter((s: { french: string; english: string }) => Boolean(s.french && s.english));

  const quiz = buildFallbackQuizFromSubtitles(sanitizedSubs);
  if (quiz.length === 0) {
    return res.status(400).json({
      error: 'Translate at least 4 subtitle lines first to build a comprehension quiz.',
    });
  }
  return res.json(quiz);
});

apiRouter.use((_req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

app.use('/api', apiRouter);
if (BASE_PATH) {
  app.use(`${BASE_PATH}/api`, apiRouter);
}

if (process.env.NODE_ENV !== 'production') {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });
  app.use(vite.middlewares);
} else {
  const distPath = path.resolve(__dirname, 'dist');
  const escapedBase = BASE_PATH.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  if (BASE_PATH) {
    app.use(BASE_PATH, express.static(distPath));
    app.get(new RegExp(`^${escapedBase}(?:/(?!api(?:/|$)).*)?$`), (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.use(express.static(distPath));
  app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
    res.sendFile(path.resolve(distPath, 'index.html'));
  });
}

const PORT = 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
