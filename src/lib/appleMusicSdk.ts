interface MusicKitInstance {
  isAuthorized: boolean;
  musicUserToken?: string;
  storefrontId?: string;
  volume: number;
  currentPlaybackTime: number;
  currentPlaybackDuration: number;
  isPlaying: boolean;
  authorize: () => Promise<string>;
  unauthorize: () => Promise<void>;
  setQueue: (opts: { song?: string; songs?: string[]; startPlaying?: boolean }) => Promise<unknown>;
  play: () => Promise<void>;
  pause: () => void;
  stop: () => void;
  seekToTime: (timeSec: number) => Promise<void>;
}

interface MusicKitGlobal {
  configure: (config: {
    developerToken: string;
    app: { name: string; build: string };
  }) => Promise<MusicKitInstance> | MusicKitInstance;
  getInstance: () => MusicKitInstance;
}

declare global {
  interface Window {
    MusicKit?: MusicKitGlobal;
  }
}

let scriptLoadPromise: Promise<void> | null = null;
let musicInstance: MusicKitInstance | null = null;

function loadMusicKitScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No browser window'));
  if (window.MusicKit) return Promise.resolve();
  if (scriptLoadPromise) return scriptLoadPromise;

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="musickit/v3/musickit.js"]',
    );
    if (existing && window.MusicKit) {
      resolve();
      return;
    }

    const onLoaded = () => {
      window.removeEventListener('musickitloaded', onLoaded);
      resolve();
    };
    window.addEventListener('musickitloaded', onLoaded);

    const script = document.createElement('script');
    script.src = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';
    script.async = true;
    script.onload = () => {
      if (window.MusicKit) {
        window.removeEventListener('musickitloaded', onLoaded);
        resolve();
      }
    };
    script.onerror = () => {
      window.removeEventListener('musickitloaded', onLoaded);
      scriptLoadPromise = null;
      reject(new Error('Could not load Apple MusicKit JS SDK'));
    };
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

export async function ensureAppleMusicKit(developerToken: string): Promise<MusicKitInstance> {
  await loadMusicKitScript();
  if (!window.MusicKit) {
    throw new Error('Apple MusicKit JS failed to initialize');
  }
  if (!musicInstance) {
    musicInstance = await window.MusicKit.configure({
      developerToken,
      app: {
        name: 'SONARA',
        build: '1.0.0',
      },
    });
  }
  return musicInstance;
}

export async function authorizeAppleMusicKit(developerToken: string): Promise<string> {
  const mk = await ensureAppleMusicKit(developerToken);
  const userToken = await mk.authorize();
  if (!userToken) {
    throw new Error('Apple Music authorization was cancelled.');
  }
  return userToken;
}

export async function unauthorizeAppleMusicKit(): Promise<void> {
  if (!musicInstance) return;
  try {
    musicInstance.stop();
    await musicInstance.unauthorize();
  } catch {
    // Ignore SDK teardown error
  }
}

export async function playAppleMusicSong(appleMusicId: string): Promise<boolean> {
  if (!musicInstance || !musicInstance.isAuthorized || !appleMusicId) return false;
  try {
    await musicInstance.setQueue({ song: appleMusicId, startPlaying: true });
    await musicInstance.play();
    return true;
  } catch {
    return false;
  }
}

export function pauseAppleMusic(): void {
  try {
    musicInstance?.pause();
  } catch {
    // Ignore
  }
}

export async function resumeAppleMusic(): Promise<boolean> {
  if (!musicInstance || !musicInstance.isAuthorized) return false;
  try {
    await musicInstance.play();
    return true;
  } catch {
    return false;
  }
}

export function seekAppleMusic(sec: number): void {
  try {
    void musicInstance?.seekToTime(Math.max(0, sec));
  } catch {
    // Ignore
  }
}

export function setAppleMusicVolume(vol: number): void {
  try {
    if (musicInstance) {
      musicInstance.volume = Math.max(0, Math.min(1, vol));
    }
  } catch {
    // Ignore
  }
}

export function getAppleMusicPlaybackState(): {
  isPlaying: boolean;
  currentTimeSec: number;
  durationSec: number;
} | null {
  if (!musicInstance || !musicInstance.isAuthorized) return null;
  return {
    isPlaying: Boolean(musicInstance.isPlaying),
    currentTimeSec: Number(musicInstance.currentPlaybackTime) || 0,
    durationSec: Number(musicInstance.currentPlaybackDuration) || 0,
  };
}
