// The YouTube IFrame API (https://developers.google.com/youtube/iframe_api_reference), loaded once from
// www.youtube.com, the only outside script the player pages' CSP allows. Only the few parts the player uses are
// typed here.

export interface YouTubePlayer {
  getCurrentTime: () => number;
  playVideo: () => void;
  destroy: () => void;
}

export interface YouTubePlayerOptions {
  /** The privacy-enhanced embed host (no cookies until the video plays). */
  host: string;
  videoId: string;
  width?: string;
  height?: string;
  playerVars: Record<string, string | number>;
  events: {
    onReady?: () => void;
    onStateChange?: (event: { data: number }) => void;
    onError?: (event: { data: number }) => void;
  };
}

export interface YouTubeApi {
  Player: new (element: HTMLElement, options: YouTubePlayerOptions) => YouTubePlayer;
}

/** Player states from the API's onStateChange. */
export const YOUTUBE_STATE = { ended: 0, playing: 1, paused: 2 } as const;

export const YOUTUBE_API_URL = "https://www.youtube.com/iframe_api";
export const YOUTUBE_EMBED_HOST = "https://www.youtube-nocookie.com";

declare global {
  interface Window {
    YT?: Partial<YouTubeApi>;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let loading: Promise<YouTubeApi> | null = null;

export function loadYouTubeApi(): Promise<YouTubeApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT as YouTubeApi);
  loading ??= new Promise<YouTubeApi>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT as YouTubeApi);
    };
    const script = document.createElement("script");
    script.src = YOUTUBE_API_URL;
    script.async = true;
    script.onerror = () => {
      loading = null;
      reject(new Error("The YouTube player didn't load"));
    };
    document.head.append(script);
  });
  return loading;
}
