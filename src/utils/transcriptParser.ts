import { SubtitleItem } from '../types';

function parseTimestamp(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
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
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

/**
 * Parse YouTube's internal json3 subtitle format:
 * { events: [{ tStartMs, dDurationMs, segs: [{ utf8: "..." }] }] }
 */
export function parseJson3Transcript(input: string | Record<string, unknown>): SubtitleItem[] | null {
  let data: any;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
    try {
      data = JSON.parse(trimmed);
    } catch {
      return null;
    }
  } else {
    data = input;
  }

  const events = Array.isArray(data?.events) ? data.events : null;
  if (!events) return null;

  const items: SubtitleItem[] = [];
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (!ev || !Array.isArray(ev.segs)) continue;

    const text = ev.segs
      .map((seg: any) => (typeof seg?.utf8 === 'string' ? seg.utf8 : ''))
      .join('')
      .replace(/\r?\n/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!text) continue;

    const startMs = typeof ev.tStartMs === 'number' && Number.isFinite(ev.tStartMs) ? ev.tStartMs : 0;
    const durMs =
      typeof ev.dDurationMs === 'number' && Number.isFinite(ev.dDurationMs) && ev.dDurationMs > 0
        ? ev.dDurationMs
        : 3000;

    const startTime = Math.max(0, startMs / 1000);
    const endTime = Math.max(startTime + 0.5, (startMs + durMs) / 1000);

    items.push({
      id: items.length + 1,
      startTime,
      endTime,
      french: decodeHtmlEntities(text),
      english: '',
    });
  }

  return items;
}

/**
 * Parse YouTube timedtext XML (srv3 `<p t="ms" d="ms">` or classic `<text start="s" dur="s">`).
 */
export function parseTimedtextXml(xml: string): SubtitleItem[] {
  const results: SubtitleItem[] = [];

  const pRegex = /<p\s+[^>]*t="(\d+)"[^>]*d="(\d+)"[^>]*>([\s\S]*?)<\/p>/g;
  let match: RegExpExecArray | null;
  while ((match = pRegex.exec(xml)) !== null) {
    const startMs = parseInt(match[1], 10);
    const durMs = parseInt(match[2], 10);
    const inner = match[3];
    let text = '';
    const sRegex = /<s[^>]*>([^<]*)<\/s>/g;
    let sMatch: RegExpExecArray | null;
    while ((sMatch = sRegex.exec(inner)) !== null) {
      text += sMatch[1];
    }
    if (!text) {
      text = inner.replace(/<[^>]+>/g, '');
    }
    const clean = decodeHtmlEntities(text).replace(/\s+/g, ' ').trim();
    if (!clean) continue;

    const startTime = Math.max(0, startMs / 1000);
    const endTime = Math.max(startTime + 0.5, (startMs + durMs) / 1000);
    results.push({
      id: results.length + 1,
      startTime,
      endTime,
      french: clean,
      english: '',
    });
  }

  if (results.length > 0) return results;

  const textRegex = /<text\s+start="([\d.]+)"(?:\s+dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g;
  while ((match = textRegex.exec(xml)) !== null) {
    const startTime = Math.max(0, parseFloat(match[1]));
    const dur = match[2] ? parseFloat(match[2]) : 3;
    const clean = decodeHtmlEntities(match[3].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (!clean) continue;

    results.push({
      id: results.length + 1,
      startTime,
      endTime: Math.max(startTime + 0.5, startTime + (Number.isFinite(dur) ? dur : 3)),
      french: clean,
      english: '',
    });
  }

  return results;
}

export function isYoutubeTimedtextUrl(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed.startsWith('https://')) return false;
  try {
    const parsed = new URL(trimmed);
    const allowedHosts = new Set(['www.youtube.com', 'youtube.com']);
    return parsed.protocol === 'https:' && allowedHosts.has(parsed.hostname) && parsed.pathname === '/api/timedtext';
  } catch {
    return false;
  }
}

/**
 * Deterministic (non-AI) parser for YouTube json3, timedtext XML, SRT, WebVTT,
 * YouTube "Show transcript" copy-paste output, or plain French lines.
 */
export function parseTranscriptText(rawText: string): SubtitleItem[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  // 0. YouTube json3 format
  const json3Items = parseJson3Transcript(normalized);
  if (json3Items && json3Items.length > 0) {
    return json3Items;
  }

  // 0b. YouTube timedtext XML (srv3 or classic)
  if (normalized.includes('<timedtext') || normalized.includes('<transcript') || /<p\s+[^>]*t="\d+"/.test(normalized)) {
    const xmlItems = parseTimedtextXml(normalized);
    if (xmlItems.length > 0) return xmlItems;
  }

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
