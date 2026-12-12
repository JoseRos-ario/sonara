import type {
  Album,
  Artist,
  LyricsPayload,
  Playlist,
  SpotifyAuthStatus,
  SpotifyDevice,
  Track,
} from '../types/music';
import { ARTWORK } from '../data/catalog';
import { parseLrc } from '../utils/musicLogic';

export function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

export async function fetchSpotifyStatus(): Promise<SpotifyAuthStatus> {
  const res = await fetch('/api/auth/spotify/status', { credentials: 'include' });
  if (!res.ok) {
    return {
      connected: false,
      configured: false,
      redirectUri: `${window.location.origin}/auth/callback`,
      profile: null,
    };
  }
  return (await res.json()) as SpotifyAuthStatus;
}

export async function fetchSpotifyAuthUrl(): Promise<{
  url?: string;
  error?: string;
  redirectUri?: string;
  configured?: boolean;
}> {
  const res = await fetch('/api/auth/spotify/url', { credentials: 'include' });
  return (await res.json()) as {
    url?: string;
    error?: string;
    redirectUri?: string;
    configured?: boolean;
  };
}

export async function disconnectSpotify(): Promise<boolean> {
  const res = await fetch('/api/auth/spotify/logout', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
  });
  return res.ok;
}

interface RawSpotifyTrack {
  id: string;
  uri?: string;
  name: string;
  duration_ms: number;
  preview_url?: string | null;
  artists?: { id: string; name: string }[];
  album?: {
    id: string;
    name: string;
    release_date?: string;
    images?: { url: string }[];
  };
}

function mapSpotifyTrack(raw: RawSpotifyTrack): Track {
  const year = Number((raw.album?.release_date || '2024').slice(0, 4)) || 2024;
  const decade: Track['decade'] =
    year >= 2020 ? '2020s' : year >= 2010 ? '2010s' : year >= 2000 ? '2000s' : '1990s';
  return {
    id: `sp-${raw.id}`,
    spotifyUri: raw.uri || `spotify:track:${raw.id}`,
    title: raw.name,
    artist: raw.artists?.map((a) => a.name).join(', ') || 'Unknown Artist',
    artistId: `sp-art-${raw.artists?.[0]?.id || 'unknown'}`,
    album: raw.album?.name || 'Single',
    albumId: `sp-alb-${raw.album?.id || 'unknown'}`,
    artworkUrl: raw.album?.images?.[0]?.url || ARTWORK.nocturne,
    accentHex: '#1DB954',
    durationSec: Math.round((raw.duration_ms || 180000) / 1000),
    year,
    genre: 'Spotify Library',
    mood: 'Late Night',
    decade,
    bpm: 112,
    bitrateLabel: 'Spotify Stream',
    previewUrl: raw.preview_url ?? null,
    source: 'spotify',
  };
}

function cleanSpotifyDescription(raw?: string | null): string {
  if (!raw) return 'Spotify playlist synced to SONARA.';
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .trim() || 'Spotify playlist synced to SONARA.';
}

export function extractSpotifyPlaylistId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/open\.spotify\.com\/playlist\/([A-Za-z0-9]{10,32})/);
  if (urlMatch) return urlMatch[1];
  const uriMatch = trimmed.match(/spotify:playlist:([A-Za-z0-9]{10,32})/);
  if (uriMatch) return uriMatch[1];
  if (/^[A-Za-z0-9]{10,32}$/.test(trimmed)) return trimmed;
  return null;
}

async function safeReadJson<T>(resp: Response): Promise<T | null> {
  const ct = resp.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return null;
  try {
    return (await resp.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchSpotifyLibraryBundle(): Promise<{
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
  recentlyPlayed: Track[];
  playlistsError?: string;
}> {
  const [likedRes, albumsRes, artistsRes, recentRes] = await Promise.all([
    fetch('/api/spotify/me/tracks?limit=50', { credentials: 'include' }).catch(() => null),
    fetch('/api/spotify/me/albums?limit=30', { credentials: 'include' }).catch(() => null),
    fetch('/api/spotify/me/following?type=artist&limit=30', { credentials: 'include' }).catch(() => null),
    fetch('/api/spotify/me/player/recently-played?limit=30', { credentials: 'include' }).catch(() => null),
  ]);

  const tracks: Track[] = [];
  const albums: Album[] = [];
  const artists: Artist[] = [];
  const playlists: Playlist[] = [];
  const recentlyPlayed: Track[] = [];
  let playlistsError: string | undefined;

  if (likedRes?.ok) {
    const data = await safeReadJson<{ items?: { track?: RawSpotifyTrack }[] }>(likedRes);
    for (const item of data?.items || []) {
      if (item.track) tracks.push(mapSpotifyTrack(item.track));
    }
  }

  if (recentRes?.ok) {
    const data = await safeReadJson<{ items?: { track?: RawSpotifyTrack }[] }>(recentRes);
    for (const item of data?.items || []) {
      if (item.track) recentlyPlayed.push(mapSpotifyTrack(item.track));
    }
  }

  if (albumsRes?.ok) {
    const data = await safeReadJson<{
      items?: {
        album?: {
          id: string;
          name: string;
          release_date?: string;
          artists?: { id: string; name: string }[];
          images?: { url: string }[];
        };
      }[];
    }>(albumsRes);
    for (const item of data?.items || []) {
      if (!item.album) continue;
      albums.push({
        id: `sp-alb-${item.album.id}`,
        title: item.album.name,
        artist: item.album.artists?.map((a) => a.name).join(', ') || 'Unknown Artist',
        artistId: `sp-art-${item.album.artists?.[0]?.id || 'unknown'}`,
        year: Number((item.album.release_date || '2024').slice(0, 4)) || 2024,
        genre: 'Saved Album',
        artworkUrl: item.album.images?.[0]?.url || ARTWORK.solar,
        accentHex: '#1DB954',
        trackIds: [],
        source: 'spotify',
      });
    }
  }

  if (artistsRes?.ok) {
    const data = await safeReadJson<{
      artists?: {
        items?: {
          id: string;
          name: string;
          genres?: string[];
          followers?: { total: number };
          images?: { url: string }[];
        }[];
      };
    }>(artistsRes);
    for (const art of data?.artists?.items || []) {
      artists.push({
        id: `sp-art-${art.id}`,
        name: art.name,
        genre: art.genres?.[0] || 'Artist',
        monthlyListeners: `${(art.followers?.total || 0).toLocaleString()} followers`,
        artworkUrl: art.images?.[0]?.url || ARTWORK.velvet,
        bio: 'Followed on Spotify.',
        followed: true,
        source: 'spotify',
      });
    }
  }

  // Paginate personal Spotify playlists cleanly (up to 150 playlists)
  const seenPlaylistIds = new Set<string>();
  type RawMePlaylist = {
    id: string;
    name: string;
    description?: string;
    owner?: { display_name?: string };
    images?: { url: string }[];
    tracks?: { total?: number };
    items?: { total?: number };
  };
  let offset = 0;
  let pageLimit = 50;
  for (let page = 0; page < 4; page++) {
    let resp: Response | null = null;
    try {
      resp = await fetch(`/api/spotify/me/playlists?limit=${pageLimit}&offset=${offset}`, {
        credentials: 'include',
      });
    } catch {
      if (page === 0) playlistsError = 'Network error while loading your Spotify playlists.';
      break;
    }

    // If Spotify rejects limit=50 on a restricted plan, retry page 0 with limit=20
    if (resp.status === 400 && page === 0 && pageLimit > 20) {
      pageLimit = 20;
      page--;
      continue;
    }

    if (!resp.ok) {
      if (page === 0) {
        const errBody = await safeReadJson<{ error?: string | { message?: string } }>(resp);
        const detail =
          typeof errBody?.error === 'string'
            ? errBody.error
            : errBody?.error?.message || `HTTP ${resp.status}`;
        playlistsError = `Spotify playlists could not be loaded (${detail}). Try reconnecting Spotify.`;
      }
      break;
    }

    const data = await safeReadJson<{
      items?: (RawMePlaylist | null)[];
      total?: number;
      next?: string | null;
    }>(resp);
    if (!data) {
      if (page === 0) playlistsError = 'Unexpected response while loading Spotify playlists.';
      break;
    }

    const batch = data.items || [];
    for (const pl of batch) {
      if (!pl || !pl.id || seenPlaylistIds.has(pl.id)) continue;
      seenPlaylistIds.add(pl.id);
      playlists.push({
        id: `sp-pl-${pl.id}`,
        name: pl.name || 'Untitled Playlist',
        description: cleanSpotifyDescription(pl.description),
        curator: pl.owner?.display_name || 'Spotify',
        artworkUrl: pl.images?.[0]?.url || ARTWORK.midnight,
        accentHex: '#1DB954',
        trackIds: [],
        totalTracks: pl.items?.total ?? pl.tracks?.total ?? 0,
        source: 'spotify',
      });
    }

    offset += batch.length;
    if (!data.next || batch.length === 0 || (typeof data.total === 'number' && offset >= data.total)) {
      break;
    }
  }

  return { tracks, albums, artists, playlists, recentlyPlayed, playlistsError };
}

export interface SpotifyCatalogSearchResult {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
  totalTracks: number;
  error?: string;
}

export async function searchSpotifyCatalog(
  query: string,
  options?: { limit?: number; offset?: number; types?: string },
): Promise<SpotifyCatalogSearchResult> {
  if (!query.trim()) {
    return { tracks: [], albums: [], artists: [], playlists: [], totalTracks: 0 };
  }
  const params = new URLSearchParams({
    q: query.trim(),
    type: options?.types || 'track,album,artist,playlist',
    limit: String(Math.min(10, Math.max(1, options?.limit ?? 10))),
    offset: String(options?.offset ?? 0),
  });
  try {
    const res = await fetch(`/api/catalog/search?${params.toString()}`, {
      credentials: 'include',
    });
    if (!res.ok) {
      let message = 'Unable to search Spotify right now.';
      try {
        const errBody = (await res.json()) as { error?: string | { message?: string } };
        if (typeof errBody.error === 'string') message = errBody.error;
        else if (errBody.error?.message) message = errBody.error.message;
      } catch {
        // Use fallback error message
      }
      return { tracks: [], albums: [], artists: [], playlists: [], totalTracks: 0, error: message };
    }

    const data = (await res.json()) as {
      tracks?: { items?: (RawSpotifyTrack | null)[]; total?: number };
      albums?: {
        items?: ({
          id: string;
          name: string;
          release_date?: string;
          artists?: { id: string; name: string }[];
          images?: { url: string }[];
        } | null)[];
      };
      artists?: {
        items?: ({
          id: string;
          name: string;
          genres?: string[];
          followers?: { total: number };
          images?: { url: string }[];
        } | null)[];
      };
      playlists?: {
        items?: ({
          id: string;
          name: string;
          description?: string;
          owner?: { display_name?: string };
          images?: { url: string }[];
        } | null)[];
      };
    };

    const tracks = (data.tracks?.items || [])
      .filter((t): t is RawSpotifyTrack => Boolean(t && t.id))
      .map(mapSpotifyTrack);

    const albums: Album[] = (data.albums?.items || [])
      .filter((a): a is NonNullable<typeof a> => Boolean(a && a.id))
      .map((alb) => ({
        id: `sp-alb-${alb.id}`,
        title: alb.name,
        artist: alb.artists?.map((a) => a.name).join(', ') || 'Unknown Artist',
        artistId: `sp-art-${alb.artists?.[0]?.id || 'unknown'}`,
        year: Number((alb.release_date || '2024').slice(0, 4)) || 2024,
        genre: 'Spotify Album',
        artworkUrl: alb.images?.[0]?.url || ARTWORK.solar,
        accentHex: '#1DB954',
        trackIds: [],
        source: 'spotify',
      }));

    const artists: Artist[] = (data.artists?.items || [])
      .filter((a): a is NonNullable<typeof a> => Boolean(a && a.id))
      .map((art) => ({
        id: `sp-art-${art.id}`,
        name: art.name,
        genre: art.genres?.[0] || 'Spotify Artist',
        monthlyListeners: `${(art.followers?.total || 0).toLocaleString()} followers`,
        artworkUrl: art.images?.[0]?.url || ARTWORK.velvet,
        bio: 'Verified artist in the Spotify catalog.',
        followed: false,
        source: 'spotify',
      }));

    const playlists: Playlist[] = (data.playlists?.items || [])
      .filter((p): p is NonNullable<typeof p> => Boolean(p && p.id))
      .map((pl) => {
        const meta = pl as { tracks?: { total?: number }; items?: { total?: number } };
        return {
          id: `sp-pl-${pl.id}`,
          name: pl.name,
          description: cleanSpotifyDescription(pl.description),
          curator: pl.owner?.display_name || 'Spotify',
          artworkUrl: pl.images?.[0]?.url || ARTWORK.midnight,
          accentHex: '#1DB954',
          trackIds: [],
          totalTracks: meta.items?.total ?? meta.tracks?.total,
          source: 'spotify',
        };
      });

    return {
      tracks,
      albums,
      artists,
      playlists,
      totalTracks: data.tracks?.total ?? tracks.length,
    };
  } catch {
    return {
      tracks: [],
      albums: [],
      artists: [],
      playlists: [],
      totalTracks: 0,
      error: 'Network error while querying Spotify catalog.',
    };
  }
}

export async function fetchSpotifyAlbumTracks(albumId: string): Promise<Track[]> {
  const rawId = albumId.replace(/^sp-alb-/, '');
  if (!rawId) return [];
  try {
    const res = await fetch(`/api/catalog/albums/${encodeURIComponent(rawId)}/tracks`, {
      credentials: 'include',
    });
    if (!res.ok) return [];
    const album = (await res.json()) as {
      id: string;
      name: string;
      release_date?: string;
      images?: { url: string }[];
      tracks?: { items?: RawSpotifyTrack[] };
    };
    return (album.tracks?.items || []).map((t) =>
      mapSpotifyTrack({
        ...t,
        album: {
          id: album.id,
          name: album.name,
          release_date: album.release_date,
          images: album.images,
        },
      }),
    );
  } catch {
    return [];
  }
}

export async function fetchSpotifyArtistTopTracks(artistId: string): Promise<Track[]> {
  const rawId = artistId.replace(/^sp-art-/, '');
  if (!rawId) return [];
  try {
    const res = await fetch(`/api/catalog/artists/${encodeURIComponent(rawId)}/top-tracks`, {
      credentials: 'include',
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { tracks?: RawSpotifyTrack[] };
    return (data.tracks || []).map(mapSpotifyTrack);
  } catch {
    return [];
  }
}

interface RawPlaylistItemWrapper {
  item?: (RawSpotifyTrack & { type?: string }) | null;
  track?: (RawSpotifyTrack & { type?: string }) | null;
}

function extractTracksFromPlaylistEntries(entries?: (RawPlaylistItemWrapper | null)[]): Track[] {
  return (entries || [])
    .map((entry) => entry?.item ?? entry?.track)
    .filter((t): t is RawSpotifyTrack => Boolean(t && t.id && t.name))
    .map(mapSpotifyTrack);
}

export async function fetchSpotifyPlaylistTracks(
  playlistId: string,
  options?: { limit?: number; offset?: number },
): Promise<{ tracks: Track[]; total: number; error?: string }> {
  const rawId = playlistId.replace(/^sp-pl-/, '');
  if (!rawId) return { tracks: [], total: 0, error: 'Invalid playlist ID.' };
  const params = new URLSearchParams({
    limit: String(options?.limit ?? 50),
    offset: String(options?.offset ?? 0),
  });
  try {
    const res = await fetch(
      `/api/catalog/playlists/${encodeURIComponent(rawId)}/tracks?${params.toString()}`,
      { credentials: 'include' },
    );
    if (!res.ok) {
      let msg = 'Could not load tracks for this Spotify playlist.';
      if (res.status === 401 || res.status === 403) {
        msg = 'Connect your Spotify account to open private or collaborative playlists.';
      } else if (res.status === 404) {
        msg = 'Spotify playlist not found or unavailable.';
      }
      return { tracks: [], total: 0, error: msg };
    }
    const data = (await res.json()) as {
      items?:
        | (RawPlaylistItemWrapper | null)[]
        | { items?: (RawPlaylistItemWrapper | null)[]; total?: number };
      tracks?: { items?: (RawPlaylistItemWrapper | null)[]; total?: number };
      total?: number;
    };
    const entries = Array.isArray(data.items)
      ? data.items
      : data.items?.items || data.tracks?.items || [];
    const total = Array.isArray(data.items)
      ? (data.total ?? entries.length)
      : (data.items?.total ?? data.tracks?.total ?? data.total ?? entries.length);
    const tracks = extractTracksFromPlaylistEntries(entries);
    return { tracks, total };
  } catch {
    return { tracks: [], total: 0, error: 'Network error loading playlist tracks.' };
  }
}

export async function fetchSpotifyPlaylistById(
  idOrUrl: string,
): Promise<{ playlist?: Playlist; tracks: Track[]; error?: string }> {
  const rawId = extractSpotifyPlaylistId(idOrUrl);
  if (!rawId) {
    return {
      tracks: [],
      error: 'Paste a valid Spotify playlist URL (open.spotify.com/playlist/...) or playlist ID.',
    };
  }
  try {
    const res = await fetch(`/api/catalog/playlists/${encodeURIComponent(rawId)}`, {
      credentials: 'include',
    });
    if (!res.ok) {
      let msg = 'Unable to load that Spotify playlist.';
      if (res.status === 401 || res.status === 403) {
        msg = 'This playlist is private. Connect your Spotify account to access it.';
      } else if (res.status === 404) {
        msg = 'Spotify playlist not found. Check the link and make sure it is public.';
      }
      return { tracks: [], error: msg };
    }
    const data = (await res.json()) as {
      id: string;
      name?: string;
      description?: string;
      owner?: { display_name?: string };
      images?: { url: string }[];
      items?: {
        total?: number;
        items?: (RawPlaylistItemWrapper | null)[];
      };
      tracks?: {
        total?: number;
        items?: (RawPlaylistItemWrapper | null)[];
      };
    };
    const entries = data.items?.items || data.tracks?.items || [];
    const tracks = extractTracksFromPlaylistEntries(entries);
    const total = data.items?.total ?? data.tracks?.total ?? tracks.length;

    const playlist: Playlist = {
      id: `sp-pl-${data.id}`,
      name: data.name || 'Spotify Playlist',
      description: cleanSpotifyDescription(data.description),
      curator: data.owner?.display_name || 'Spotify',
      artworkUrl: data.images?.[0]?.url || tracks[0]?.artworkUrl || ARTWORK.midnight,
      accentHex: '#1DB954',
      trackIds: tracks.map((t) => t.id),
      totalTracks: total,
      source: 'spotify',
    };
    return { playlist, tracks };
  } catch {
    return { tracks: [], error: 'Network error while fetching Spotify playlist.' };
  }
}

export async function fetchSpotifyDevices(): Promise<SpotifyDevice[]> {
  try {
    const res = await fetch('/api/spotify/me/player/devices', { credentials: 'include' });
    if (!res.ok) return [];
    const data = await safeReadJson<{ devices?: SpotifyDevice[] }>(res);
    return data?.devices || [];
  } catch {
    return [];
  }
}

export async function fetchSpotifyPlaybackState(): Promise<{
  isPlaying: boolean;
  progressMs: number;
  durationMs: number;
  trackUri?: string;
} | null> {
  try {
    const res = await fetch('/api/spotify/me/player', { credentials: 'include' });
    if (!res.ok || res.status === 204) return null;
    const data = await safeReadJson<{
      is_playing?: boolean;
      progress_ms?: number;
      item?: { uri?: string; duration_ms?: number };
    }>(res);
    if (!data || typeof data.progress_ms !== 'number') return null;
    return {
      isPlaying: Boolean(data.is_playing),
      progressMs: data.progress_ms,
      durationMs: data.item?.duration_ms ?? 0,
      trackUri: data.item?.uri,
    };
  } catch {
    return null;
  }
}

export async function transferSpotifyPlayback(deviceId: string, play = false): Promise<boolean> {
  try {
    const res = await fetch('/api/spotify/me/player', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_ids: [deviceId], play }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface SpotifyPlaybackResult {
  ok: boolean;
  status?: number;
  message?: string;
}

async function readSpotifyErrorMessage(res: Response): Promise<string> {
  const errBody = await safeReadJson<{ error?: string | { message?: string; reason?: string } }>(res);
  if (typeof errBody?.error === 'string') return errBody.error;
  if (errBody?.error?.message) return errBody.error.message;
  return `Spotify playback returned HTTP ${res.status}`;
}

export async function controlSpotifyPlayback(
  action: 'play' | 'pause' | 'next' | 'previous' | 'seek' | 'volume',
  payload?: { uris?: string[]; positionMs?: number; volumePercent?: number; deviceId?: string },
): Promise<SpotifyPlaybackResult> {
  const deviceQuery = payload?.deviceId ? `?device_id=${encodeURIComponent(payload.deviceId)}` : '';
  try {
    if (action === 'play') {
      const sendPlay = () =>
        fetch(`/api/spotify/me/player/play${deviceQuery}`, {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload?.uris ? { uris: payload.uris } : {}),
        });

      let res = await sendPlay();
      // If Spotify reports 404 (device not yet active), transfer playback to the device and retry once
      if (!res.ok && res.status === 404 && payload?.deviceId) {
        const transferred = await transferSpotifyPlayback(payload.deviceId, false);
        if (transferred) {
          await new Promise((r) => window.setTimeout(r, 250));
          res = await sendPlay();
        }
      }
      if (res.ok) return { ok: true, status: res.status };
      return { ok: false, status: res.status, message: await readSpotifyErrorMessage(res) };
    }
    if (action === 'pause') {
      const res = await fetch(`/api/spotify/me/player/pause${deviceQuery}`, {
        method: 'PUT',
        credentials: 'include',
      });
      return res.ok
        ? { ok: true, status: res.status }
        : { ok: false, status: res.status, message: await readSpotifyErrorMessage(res) };
    }
    if (action === 'next' || action === 'previous') {
      const res = await fetch(`/api/spotify/me/player/${action}${deviceQuery}`, {
        method: 'POST',
        credentials: 'include',
      });
      return res.ok
        ? { ok: true, status: res.status }
        : { ok: false, status: res.status, message: await readSpotifyErrorMessage(res) };
    }
    if (action === 'seek' && typeof payload?.positionMs === 'number') {
      const res = await fetch(
        `/api/spotify/me/player/seek?position_ms=${Math.round(payload.positionMs)}${payload.deviceId ? `&device_id=${encodeURIComponent(payload.deviceId)}` : ''}`,
        { method: 'PUT', credentials: 'include' },
      );
      return res.ok
        ? { ok: true, status: res.status }
        : { ok: false, status: res.status, message: await readSpotifyErrorMessage(res) };
    }
    if (action === 'volume' && typeof payload?.volumePercent === 'number') {
      const res = await fetch(
        `/api/spotify/me/player/volume?volume_percent=${Math.round(payload.volumePercent)}`,
        { method: 'PUT', credentials: 'include' },
      );
      return res.ok
        ? { ok: true, status: res.status }
        : { ok: false, status: res.status, message: await readSpotifyErrorMessage(res) };
    }
    return { ok: false, message: 'Unsupported playback command.' };
  } catch {
    return { ok: false, message: 'Network error reaching Spotify playback API.' };
  }
}

export async function fetchTrackLyrics(track: Track): Promise<LyricsPayload> {
  if (track.syncedLrc) {
    return {
      status: 'synchronized',
      lines: parseLrc(track.syncedLrc, track.durationSec),
      plainText: track.plainLyrics || '',
      source: 'SONARA Synced Catalog',
    };
  }
  if (track.plainLyrics) {
    return {
      status: 'unsynchronized',
      lines: [],
      plainText: track.plainLyrics,
      source: 'SONARA Lyric Archive',
    };
  }

  // Try legitimate LRCLIB synchronized lyrics provider via server proxy
  try {
    const params = new URLSearchParams({
      track: track.title,
      artist: track.artist,
      album: track.album,
      duration: String(track.durationSec),
    });
    const res = await fetch(`/api/lyrics?${params.toString()}`);
    if (res.ok) {
      const data = (await res.json()) as {
        status: 'synchronized' | 'unsynchronized' | 'unavailable';
        syncedLyrics: string | null;
        plainLyrics: string | null;
        source: string;
      };
      if (data.status === 'synchronized' && data.syncedLyrics) {
        return {
          status: 'synchronized',
          lines: parseLrc(data.syncedLyrics, track.durationSec),
          plainText: data.plainLyrics || '',
          source: data.source || 'LRCLIB',
        };
      }
      if (data.status === 'unsynchronized' && data.plainLyrics) {
        return {
          status: 'unsynchronized',
          lines: [],
          plainText: data.plainLyrics,
          source: data.source || 'LRCLIB',
        };
      }
    }
  } catch {
    // Fall through to unavailable
  }

  return {
    status: 'unavailable',
    lines: [],
    plainText: '',
    source: 'LRCLIB',
  };
}
