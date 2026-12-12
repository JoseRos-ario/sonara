// Official Spotify Web Playback SDK bridge for Spotify Premium users

export interface SpotifyWebPlayerState {
  paused: boolean;
  positionMs: number;
  durationMs: number;
  trackUri?: string;
  trackMeta?: {
    id: string;
    name: string;
    artist: string;
    album: string;
    artworkUrl: string;
    durationSec: number;
  };
}

export interface SpotifySdkError {
  type: 'initialization' | 'authentication' | 'account' | 'playback';
  message: string;
}

interface SpotifyPlayerInstance {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  activateElement?: () => Promise<void>;
  setVolume: (volume: number) => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  getCurrentState: () => Promise<{
    paused?: boolean;
    position?: number;
    duration?: number;
    track_window?: { current_track?: { uri?: string } };
  } | null>;
  addListener: (event: string, cb: (payload: unknown) => void) => boolean;
}

declare global {
  interface Window {
    Spotify?: {
      Player: new (options: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
        enableMediaSession?: boolean;
      }) => SpotifyPlayerInstance;
    };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

let sdkLoadPromise: Promise<boolean> | null = null;

function loadSpotifyWebPlaybackSdk(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Spotify?.Player) return Promise.resolve(true);
  if (sdkLoadPromise) return sdkLoadPromise;

  sdkLoadPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://sdk.scdn.co/spotify-player.js"]',
    );
    const timeout = window.setTimeout(() => resolve(Boolean(window.Spotify?.Player)), 8000);

    window.onSpotifyWebPlaybackSDKReady = () => {
      window.clearTimeout(timeout);
      resolve(true);
    };

    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://sdk.scdn.co/spotify-player.js';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        resolve(false);
      };
      document.body.appendChild(script);
    }
  });

  return sdkLoadPromise;
}

async function fetchSdkAccessToken(): Promise<string | null> {
  try {
    const res = await fetch('/api/auth/spotify/sdk-token', { credentials: 'include' });
    if (!res.ok) return null;
    const data = (await res.json()) as { accessToken?: string };
    return data.accessToken || null;
  } catch {
    return null;
  }
}

export interface SpotifySdkController {
  disconnect: () => void;
  activateElement: () => void;
  setVolume: (vol: number) => void;
  pause: () => void;
  resume: () => void;
  seek: (ms: number) => void;
  getPlaybackState: () => Promise<SpotifyWebPlayerState | null>;
}

export async function initSpotifyWebPlayer(callbacks: {
  initialVolume: number;
  onReady: (deviceId: string) => void;
  onNotReady: () => void;
  onStateChange: (state: SpotifyWebPlayerState) => void;
  onError?: (err: SpotifySdkError) => void;
}): Promise<SpotifySdkController | null> {
  const loaded = await loadSpotifyWebPlaybackSdk();
  if (!loaded || !window.Spotify?.Player) {
    callbacks.onError?.({
      type: 'initialization',
      message: 'Spotify Web Playback SDK could not load in this browser.',
    });
    return null;
  }

  const player = new window.Spotify.Player({
    name: 'SONARA Web Player',
    volume: callbacks.initialVolume,
    enableMediaSession: true,
    getOAuthToken: async (cb) => {
      const token = await fetchSdkAccessToken();
      if (token) cb(token);
    },
  });

  player.addListener('ready', (payload) => {
    const { device_id } = (payload || {}) as { device_id?: string };
    if (device_id) callbacks.onReady(device_id);
  });

  player.addListener('not_ready', () => {
    callbacks.onNotReady();
  });

  player.addListener('initialization_error', (payload) => {
    const msg = ((payload || {}) as { message?: string }).message || 'Browser DRM initialization failed.';
    callbacks.onError?.({ type: 'initialization', message: msg });
  });

  player.addListener('authentication_error', (payload) => {
    const msg =
      ((payload || {}) as { message?: string }).message ||
      'Spotify streaming permission expired. Please reconnect Spotify.';
    callbacks.onError?.({ type: 'authentication', message: msg });
  });

  player.addListener('account_error', (payload) => {
    const msg =
      ((payload || {}) as { message?: string }).message ||
      'Full web playback requires a Spotify Premium subscription.';
    callbacks.onError?.({ type: 'account', message: msg });
  });

  player.addListener('playback_error', (payload) => {
    const msg = ((payload || {}) as { message?: string }).message || 'Spotify playback error.';
    callbacks.onError?.({ type: 'playback', message: msg });
  });

  player.addListener('player_state_changed', (payload) => {
    if (!payload) return;
    const st = payload as {
      paused?: boolean;
      position?: number;
      duration?: number;
      track_window?: {
        current_track?: {
          id?: string;
          uri?: string;
          name?: string;
          duration_ms?: number;
          artists?: { name?: string }[];
          album?: { name?: string; images?: { url?: string }[] };
        };
      };
    };
    const ct = st.track_window?.current_track;
    callbacks.onStateChange({
      paused: Boolean(st.paused),
      positionMs: st.position ?? 0,
      durationMs: st.duration ?? 0,
      trackUri: ct?.uri,
      trackMeta:
        ct?.uri && ct?.name
          ? {
              id: ct.id || ct.uri.split(':').pop() || ct.uri,
              name: ct.name,
              artist: (ct.artists || []).map((a) => a.name).filter(Boolean).join(', ') || 'Spotify Artist',
              album: ct.album?.name || 'Spotify',
              artworkUrl: ct.album?.images?.[0]?.url || '',
              durationSec: Math.max(15, Math.round((ct.duration_ms || st.duration || 180000) / 1000)),
            }
          : undefined,
    });
  });

  const connected = await player.connect().catch(() => false);
  if (!connected) {
    player.disconnect();
    callbacks.onError?.({
      type: 'initialization',
      message: 'Could not connect to Spotify Web Playback SDK.',
    });
    return null;
  }

  return {
    disconnect: () => player.disconnect(),
    activateElement: () => {
      try {
        player.activateElement?.().catch(() => {});
      } catch {
        // Ignore if unsupported
      }
    },
    setVolume: (vol) => {
      player.setVolume(Math.max(0, Math.min(1, vol))).catch(() => {});
    },
    pause: () => {
      player.pause().catch(() => {});
    },
    resume: () => {
      player.resume().catch(() => {});
    },
    seek: (ms) => {
      player.seek(Math.max(0, Math.round(ms))).catch(() => {});
    },
    getPlaybackState: async () => {
      try {
        const st = await player.getCurrentState();
        if (!st) return null;
        return {
          paused: Boolean(st.paused),
          positionMs: st.position ?? 0,
          durationMs: st.duration ?? 0,
          trackUri: st.track_window?.current_track?.uri,
        };
      } catch {
        return null;
      }
    },
  };
}
