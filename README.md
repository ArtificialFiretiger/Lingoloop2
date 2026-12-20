# CinéFrançais

Add French YouTube videos to your personal server-side library, attach subtitles via `youtube-transcript` or manual import (`.json3`, `timedtext` URL, `.srt`, `.vtt`, or transcript text), and study them with an embedded YouTube player, on-demand English translation, clickable word lookup, flashcards, and comprehension quizzes.

## Features

- **Server-Side Curated Channels Library**: Every channel and YouTube video you add—along with any uploaded, fetched, or translated subtitles—is stored on the server in `data/library.json` via atomic file writes. Filter saved videos by channel and remove videos anytime. No YouTube search or hardcoded starter catalog.
- **YouTube Subtitle Extraction (`youtube-transcript`)**: Extracts authentic video captions via `youtube-transcript` without any AI fallback for subtitles. Supports French (`fr`, `fr-*`) and falls back to the video's default track if a French track isn't listed. When captions are returned, they are automatically saved to the video in the server library.
- **Transcript / JSON3 / SRT / VTT Importer**: Paste YouTube `json3` caption JSON, a `timedtext` URL from DevTools, copy-pasted YouTube *"Show transcript"* text, or upload `.json` / `.json3` / `.srt` / `.vtt` / `.txt` files directly. Loaded immediately with timestamps preserved and no upfront AI translation—translate individual snippets (or batches of up to 60 via **Translate All**) on demand later, with translations saved back to the server. Includes an in-app **How to add SRT / JSON3?** popup guide with DevTools steps and copyable `json3` / `.srt` examples.
- **On-Demand Translation & Word Lookup**: Translates French caption lines to English using free public translation services (Wikimedia MinT primary, MyMemory fallback) with no API key required. Click any word for a Wiktionary dictionary lookup that automatically follows inflected forms (like participles, plurals, and verb conjugations) to the base lemma's English definition, with French IPA pronunciation, Web Speech audio, and a `localStorage`-persisted vocabulary flashcard deck.
- **Synced YouTube IFrame Player**: Uses the official YouTube IFrame Player API (`youtube-nocookie.com`) for real-time subtitle highlighting, click-to-seek, playback speed control (`0.75x`, `1x`, `1.25x`), custom **In / Out** A–B loop points, per-video subtitle timing sync (`-5s` / `-1s` / `-0.5s` / `+0.5s` / `+1s` / `+5s` saved in `localStorage`), and French CC defaults.
- **Comprehension Quizzes**: Builds a 3-question French-to-English comprehension quiz directly from the active video's translated subtitle lines (no AI API key needed).

## Running Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Optional environment variables in `.env` (see `.env.example`) — no API key is required for translation:
   ```env
   TRANSLATE_EMAIL="optional_email_for_mymemory_fallback_quota"
   ```
3. Start the dev server (runs Express + Vite on port `3000`):
   ```bash
   npm run dev
   ```

## Server Storage

- **Import & Export Library**: Back up or move your saved YouTube links, channel metadata, uploaded subtitles, and any saved translations as portable JSON (full library or single video), with merge or replace import modes.

User-added videos, channels, and saved subtitles persist in `data/library.json` (gitignored) through the Express API. All client requests automatically resolve against Vite's `base` path (`/lingo/`), and the server mounts the API at both `/api/*` and `/lingo/api/*` (configurable via `APP_BASE_PATH`):
- `GET /lingo/api/library` — load all saved videos and subtitles
- `POST /lingo/api/library/videos` — add a YouTube video by URL or 11-character ID (fetches metadata via YouTube oEmbed)
- `PUT /lingo/api/library/videos/:videoId/subtitles` — save or update uploaded/translated subtitles for a video
- `POST /lingo/api/library/import` — bulk-import exported YouTube links and subtitles (`merge` or `replace`)
- `DELETE /lingo/api/library/videos/:videoId` — remove a video and its subtitles

## Deploying to a PHP Subdirectory (`/lingo/`)

The built `dist/` folder includes a zero-dependency PHP API backend (copied from `public/`) so `.github/workflows/main.yml` works directly on PHP/Apache hosting at `https://www.artificialfiretiger.com/lingo/`:
- `public/.htaccess` & `public/api/.htaccess` route `/lingo/api/*` to `api/index.php` and add SPA fallback to `index.html`.
- `public/data/.htaccess` blocks direct web access to `data/library.json`. Saved videos and subtitles are created at runtime in `/public_html/lingo/data/library.json` (ensure `data/` is writable by PHP, and note that `library.json` is not committed so FTP deploys won't overwrite it).
- **No API Key Needed on PHP**: translation, word lookup, and quizzes work out of the box using Wikimedia MinT, MyMemory (fallback), and Wiktionary. Optionally copy `api/config.example.php` to `api/config.php` to set `TRANSLATE_EMAIL` for a higher MyMemory daily fallback quota. `api/.htaccess` blocks direct HTTP access to `config.php` and `.env`.
- `vite.config.ts` sets `base: '/lingo/'`, so built assets and API requests automatically target `/lingo/` and `/lingo/api/...`.
- When running with Node.js locally or on a Node host, `server.ts` serves both `/lingo/api/*` and `/api/*` (override with `APP_BASE_PATH`).

## Note on Cloud / Datacenter IPs

YouTube frequently returns `LOGIN_REQUIRED` (*"Sign in to confirm you're not a bot"*) to unauthenticated `youtube-transcript` requests coming from cloud/datacenter IP ranges (such as Cloud Run). When that happens, the app explicitly reports the block instead of fabricating subtitles. You can still:
- Run the app locally on a residential network where `youtube-transcript` works directly,
- Watch with French CC enabled inside the embedded YouTube player, or
- Open **Import SRT / JSON3** to paste YouTube's `json3` / `timedtext` response or upload an `.srt`/`.vtt` file to save synced subtitles on the server.
