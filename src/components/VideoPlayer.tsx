import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Pause, Play, Repeat, AlertCircle } from 'lucide-react';

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        config: {
          host?: string;
          videoId: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        PLAYING: number;
        PAUSED: number;
        ENDED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  destroy: () => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  setPlaybackRate: (rate: number) => void;
}

interface VideoPlayerProps {
  videoId: string;
  seekRequest: { time: number; nonce: number } | null;
  onTimeUpdate: (time: number) => void;
  playbackRate: number;
  onSpeedChange: (speed: number) => void;
  isLooping: boolean;
  onToggleLoop: () => void;
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      resolve();
    };

    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

function getYoutubeErrorMessage(code: number): string {
  switch (code) {
    case 2:
      return 'Invalid YouTube video ID.';
    case 5:
      return 'The HTML5 player encountered a playback error.';
    case 100:
      return 'This YouTube video was not found or has been marked private.';
    case 101:
    case 150:
      return 'The video owner has disabled embedded playback on external sites.';
    default:
      return 'YouTube reported a playback error for this video.';
  }
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  videoId,
  seekRequest,
  onTimeUpdate,
  playbackRate,
  onSpeedChange,
  isLooping,
  onToggleLoop,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const pollRef = useRef<number | null>(null);
  const onTimeUpdateRef = useRef(onTimeUpdate);
  const playbackRateRef = useRef(playbackRate);

  const [isReady, setIsReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);

  onTimeUpdateRef.current = onTimeUpdate;
  playbackRateRef.current = playbackRate;

  useEffect(() => {
    let cancelled = false;
    setIsReady(false);
    setIsPlaying(false);
    setPlayerError(null);

    const stopPolling = () => {
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };

    loadYouTubeIframeApi().then(() => {
      if (cancelled || !containerRef.current || !window.YT?.Player) return;

      // Mount into a fresh child div so React never loses track of containerRef
      containerRef.current.innerHTML = '';
      const mountEl = document.createElement('div');
      mountEl.className = 'w-full h-full';
      containerRef.current.appendChild(mountEl);

      playerRef.current = new window.YT.Player(mountEl, {
        host: 'https://www.youtube-nocookie.com',
        videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          modestbranding: 1,
          rel: 0,
          cc_load_policy: 1,
          cc_lang_pref: 'fr',
          hl: 'fr',
          playsinline: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (event) => {
            if (cancelled) return;
            setIsReady(true);
            try {
              event.target.setPlaybackRate(playbackRateRef.current);
            } catch {
              // ignore unsupported rate errors before playback starts
            }
          },
          onStateChange: (event) => {
            if (cancelled) return;
            const playing = event.data === (window.YT?.PlayerState?.PLAYING ?? 1);
            setIsPlaying(playing);
            stopPolling();
            if (playing) {
              pollRef.current = window.setInterval(() => {
                try {
                  const t = event.target.getCurrentTime();
                  if (typeof t === 'number' && Number.isFinite(t)) {
                    onTimeUpdateRef.current(t);
                  }
                } catch {
                  // player may have been torn down
                }
              }, 250);
            }
          },
          onError: (event) => {
            if (cancelled) return;
            setPlayerError(getYoutubeErrorMessage(event.data));
          },
        },
      });
    });

    return () => {
      cancelled = true;
      stopPolling();
      try {
        playerRef.current?.destroy();
      } catch {
        // ignore cleanup error
      }
      playerRef.current = null;
    };
  }, [videoId]);

  useEffect(() => {
    if (!isReady || !playerRef.current) return;
    try {
      playerRef.current.setPlaybackRate(playbackRate);
    } catch {
      // ignore if YouTube restricts playback rate for this video
    }
  }, [playbackRate, isReady]);

  useEffect(() => {
    if (!seekRequest || !isReady || !playerRef.current) return;
    try {
      playerRef.current.seekTo(seekRequest.time, true);
    } catch {
      // ignore
    }
  }, [seekRequest, isReady]);

  const handleTogglePlay = () => {
    if (!isReady || !playerRef.current) return;
    try {
      if (isPlaying) {
        playerRef.current.pauseVideo();
      } else {
        playerRef.current.playVideo();
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-3">
      <div className="relative w-full aspect-video bg-slate-900 rounded-2xl overflow-hidden shadow-2xl border border-slate-800">
        {playerError ? (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-slate-900 text-slate-200 gap-3">
            <AlertCircle className="w-8 h-8 text-amber-400" />
            <p className="text-sm font-semibold max-w-md">{playerError}</p>
            <a
              href={`https://www.youtube.com/watch?v=${videoId}`}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open on YouTube</span>
            </a>
          </div>
        ) : (
          <div ref={containerRef} className="w-full h-full" />
        )}
      </div>

      {/* Synced player controls bar placed outside iframe so YouTube native controls stay unobstructed */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={!isReady || Boolean(playerError)}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg transition-colors text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleLoop}
            className={`px-3 py-1.5 rounded-lg transition-colors inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${
              isLooping
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
            }`}
            title="Loop active subtitle segment"
          >
            <Repeat className="w-3.5 h-3.5" />
            <span>{isLooping ? 'Loop On' : 'Loop Line'}</span>
          </button>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 rounded-lg p-0.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
            {[0.75, 1.0, 1.25].map((speed) => (
              <button
                key={speed}
                type="button"
                onClick={() => onSpeedChange(speed)}
                className={`px-2.5 py-1 rounded-md transition-colors tabular-nums whitespace-nowrap ${
                  playbackRate === speed
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                    : 'hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {speed}x
              </button>
            ))}
          </div>

          <a
            href={`https://www.youtube.com/watch?v=${videoId}`}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 inline-flex items-center gap-1 whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>YouTube</span>
          </a>
        </div>
      </div>
    </div>
  );
};
