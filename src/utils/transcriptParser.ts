import { SubtitleItem } from '../types';

function parseTimestamp(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return null;
}

/**
 * Deterministic (non-AI) parser for SRT, WebVTT, YouTube "Show transcript"
 * copy-paste output, or plain French lines.
 */
export function parseTranscriptText(rawText: string): SubtitleItem[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  // 1. SRT / WebVTT cues (contains "-->")
  if (normalized.includes('-->')) {
    const blocks = normalized
      .replace(/^WEBVTT[^\n]*\n*/i, '')
      .split(/\n{2,}/);

    const cues: SubtitleItem[] = [];
    for (const block of blocks) {
      const lines = block
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const timeIdx = lines.findIndex((l) => l.includes('-->'));
      if (timeIdx === -1) continue;

      const [startRaw, endRawWithSettings] = lines[timeIdx].split('-->');
      const endRaw = endRawWithSettings.trim().split(/\s+/)[0];
      const startTime = parseTimestamp(startRaw);
      const endTime = parseTimestamp(endRaw);
      if (startTime === null || endTime === null) continue;

      const text = lines
        .slice(timeIdx + 1)
        .join(' ')
        .replace(/<[^>]+>/g, '')
        .trim();
      if (!text) continue;

      cues.push({
        id: cues.length + 1,
        startTime,
        endTime: Math.max(endTime, startTime + 0.5),
        french: text,
        english: '',
      });
    }
    if (cues.length > 0) return cues;
  }

  // 2. YouTube "Show transcript" copy-paste format:
  // Either "0:05\nBonjour tout le monde" or "0:05 Bonjour tout le monde"
  const lines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const ytPairs: Array<{ startTime: number; text: string }> = [];
  let pendingTime: number | null = null;

  for (const line of lines) {
    // Timestamp alone on a line
    const soloMatch = line.match(/^(\d{1,2}:\d{2}(?::\d{2})?)$/);
    if (soloMatch) {
      const t = parseTimestamp(soloMatch[1]);
      if (t !== null) {
        pendingTime = t;
        continue;
      }
    }

    // Inline timestamp + text on the same line
    const inlineMatch = line.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s+(.+)$/);
    if (inlineMatch) {
      const t = parseTimestamp(inlineMatch[1]);
      if (t !== null) {
        ytPairs.push({ startTime: t, text: inlineMatch[2].trim() });
        pendingTime = null;
        continue;
      }
    }

    if (pendingTime !== null) {
      ytPairs.push({ startTime: pendingTime, text: line });
      pendingTime = null;
    } else if (ytPairs.length > 0) {
      ytPairs[ytPairs.length - 1].text += ` ${line}`;
    }
  }

  if (ytPairs.length > 0) {
    return ytPairs.map((pair, idx) => {
      const nextStart = ytPairs[idx + 1]?.startTime;
      const endTime = nextStart !== undefined ? Math.max(nextStart, pair.startTime + 0.5) : pair.startTime + 4;
      return {
        id: idx + 1,
        startTime: pair.startTime,
        endTime,
        french: pair.text,
        english: '',
      };
    });
  }

  // 3. Plain text fallback (deterministic split by sentence/line, no AI generation)
  return lines.map((line, idx) => ({
    id: idx + 1,
    startTime: idx * 4,
    endTime: (idx + 1) * 4,
    french: line,
    english: '',
  }));
}

export function extractYoutubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[\w-]{11}$/.test(trimmed)) return trimmed;
  const patterns = [
    /(?:youtube\.com\/watch\?(?:.*&)?v=)([\w-]{11})/,
    /(?:youtu\.be\/)([\w-]{11})/,
    /(?:youtube\.com\/embed\/)([\w-]{11})/,
    /(?:youtube\.com\/shorts\/)([\w-]{11})/,
    /(?:youtube\.com\/live\/)([\w-]{11})/,
  ];
  for (const p of patterns) {
    const m = trimmed.match(p);
    if (m) return m[1];
  }
  return null;
}
