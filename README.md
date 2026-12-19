# CinéFrançais

Discover French YouTube videos with closed captions, extract subtitles via `youtube-transcript`, and study them with an embedded YouTube player, real-time English translation, clickable word lookup, flashcards, and comprehension quizzes.

## Features

- **Real YouTube CC Search**: Searches YouTube directly for French videos filtered for Subtitles / Closed Captions (`EgIoAQ==`). Includes verified starter channels (`innerFrench`, `Français avec Pierre`, `Piece of French`).
- **YouTube Subtitle Extraction (`youtube-transcript`)**: Extracts authentic video captions via `youtube-transcript` without any AI fallback for subtitles. Supports French (`fr`, `fr-*`) and falls back to the video's default track if a French track isn't listed.
- **Real-Time Translation & Word Lookup**: Translates extracted or imported French caption lines to English on the server using Gemini (`@google/genai`), with click-to-lookup dictionary cards, IPA pronunciation, Web Speech audio, and a `localStorage`-persisted vocabulary flashcard deck.
- **Deterministic Transcript / JSON3 / SRT / VTT Importer**: Paste YouTube `json3` caption JSON, a `timedtext` URL from DevTools, copy-pasted YouTube *"Show transcript"* text, or upload `.json` / `.json3` / `.srt` / `.vtt` / `.txt` caption files directly — parsed deterministically with timestamps preserved (no AI subtitle generation). Includes an in-app **How to add SRT?** popup guide with step-by-step DevTools instructions and copyable `json3` / `.srt` examples.
- **Synced YouTube IFrame Player**: Uses the official YouTube IFrame Player API (`youtube-nocookie.com`) for real-time subtitle highlighting, click-to-seek, playback speed control (`0.75x`, `1x`, `1.25x`), segment looping, and French CC defaults.
- **Comprehension Quizzes**: Generates a 3-question French listening comprehension quiz from the active video context.

## Running Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables in `.env` (see `.env.example`):
   ```env
   GEMINI_API_KEY="your_gemini_api_key"
   ```
3. Start the dev server (runs Express + Vite on port `3000`):
   ```bash
   npm run dev
   ```

## Note on Cloud / Datacenter IPs

YouTube frequently returns `LOGIN_REQUIRED` (*"Sign in to confirm you're not a bot"*) to unauthenticated `youtube-transcript` requests coming from cloud/datacenter IP ranges (such as Cloud Run). When that happens, the app explicitly reports the block instead of fabricating subtitles. You can still:
- Run the app locally on a residential network where `youtube-transcript` works directly,
- Watch with French CC enabled inside the embedded YouTube player, or
- Open the **Import Transcript / SRT** tab to paste the transcript from YouTube's *"Show transcript"* panel or upload an `.srt`/`.vtt` file for immediate synced bilingual study.
