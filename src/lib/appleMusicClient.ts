import type {
  Album,
  AppleMusicAuthStatus,
  Artist,
  Playlist,
  Track,
} from '../types/music';
import { ARTWORK } from '../data/catalog';

const APPLE_ACCENT = '#FA243C';

function deriveDecade(year: number): Track['decade'] {
  return year >= 2020 ? '2020s' : year >= 2010 ? '2010s' : year >= 2000 ? '2000s' : '1990s';
}

function upgradeArtworkClient(url?: string | null): string {
  if (!url) return ARTWORK.nocturne;
  return url.replace(/\{w\}/g, '600').replace(/\{h\}/g, '600');
}

interface RawAppleCatalogTrack {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  album: string;
  albumId: string;
  artworkUrl: string;
  durationSec: number;
  year: number;
  genre: string;
  previewUrl: string | null;
}

function mapAppleCatalogTrack(raw: RawAppleCatalogTrack): Track {
  const year = raw.year || 2024;
  return {
    id: `am-${raw.id}`,
    appleMusicId: raw.id,
    title: raw.title,
    artist: raw.artist,
    artistId: `am-art-${raw.artistId}`,
    album: raw.album,
    albumId: `am-alb-${raw.albumId}`,
    artworkUrl: raw.artworkUrl || ARTWORK.nocturne,
    accentHex: APPLE_ACCENT,
    durationSec: Math.max(15, raw.durationSec || 180),
    year,
    genre: raw.genre || 'Apple Music',
    mood: 'Late Night',
    decade: deriveDecade(year),
    bpm: 110,
    bitrateLabel: 'Apple Music AAC',
    previewUrl: raw.previewUrl ?? null,
    source: 'apple',
  };
}

export async function fetchAppleMusicStatus(): Promise<AppleMusicAuthStatus> {
  try {
    const res = await fetch('/api/auth/apple/status', { credentials: 'include' });
    if (!res.ok) {
      return { connected: false, configured: false, catalogAvailable: true, storefront: 'us' };
    }
    return (await res.json()) as AppleMusicAuthStatus;
  } catch {
    return { connected: false, configured: false, catalogAvailable: true, storefront: 'us' };
  }
}

export async function fetchAppleDeveloperToken(): Promise<{
  developerToken?: string;
  configured?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/auth/apple/developer-token', { credentials: 'include' });
    return (await res.json()) as {
      developerToken?: string;
      configured?: boolean;
      error?: string;
    };
  } catch {
    return { error: 'Network error requesting Apple Music developer token.' };
  }
}

export async function saveAppleMusicUserSession(musicUserToken: string): Promise<{
  connected: boolean;
  storefront?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/auth/apple/session', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ musicUserToken }),
    });
    const data = (await res.json()) as {
      connected?: boolean;
      storefront?: string;
      error?: string;
    };
    return {
      connected: Boolean(res.ok && data.connected),
      storefront: data.storefront,
      error: data.error,
    };
  } catch {
    return { connected: false, error: 'Network error saving Apple Music session.' };
  }
}

export async function disconnectAppleMusic(): Promise<boolean> {
  try {
    const res = await fetch('/api/auth/apple/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface AppleMusicCatalogSearchResult {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  error?: string;
}

export async function searchAppleMusicCatalog(
  query: string,
  options?: { limit?: number; country?: string },
): Promise<AppleMusicCatalogSearchResult> {
  const trimmed = query.trim();
  if (!trimmed) return { tracks: [], albums: [], artists: [] };

  const params = new URLSearchParams({
    q: trimmed,
    limit: String(Math.max(1, Math.min(25, options?.limit ?? 12))),
    country: options?.country || 'US',
  });

  try {
    const res = await fetch(`/api/apple-music/catalog/search?${params.toString()}`);
    if (!res.ok) {
      return { tracks: [], albums: [], artists: [], error: 'Unable to search Apple Music right now.' };
    }
    const data = (await res.json()) as {
      tracks?: RawAppleCatalogTrack[];
      albums?: {
        id: string;
        title: string;
        artist: string;
        artistId: string;
        year: number;
        genre: string;
        artworkUrl: string;
      }[];
      artists?: {
        id: string;
        name: string;
        genre: string;
        artworkUrl: string;
      }[];
    };

    const tracks = (data.tracks || []).map(mapAppleCatalogTrack);
    const albums: Album[] = (data.albums || []).map((a) => ({
      id: `am-alb-${a.id}`,
      title: a.title,
      artist: a.artist,
      artistId: `am-art-${a.artistId}`,
      year: a.year || 2024,
      genre: a.genre || 'Apple Music',
      artworkUrl: a.artworkUrl || ARTWORK.solar,
      accentHex: APPLE_ACCENT,
      trackIds: [],
      source: 'apple',
    }));
    const artists: Artist[] = (data.artists || []).map((art) => ({
      id: `am-art-${art.id}`,
      name: art.name,
      genre: art.genre || 'Apple Music',
      monthlyListeners: 'Apple Music Catalog',
      artworkUrl: art.artworkUrl || ARTWORK.velvet,
      bio: 'Available in the Apple Music catalog.',
      followed: false,
      source: 'apple',
    }));

    return { tracks, albums, artists };
  } catch {
    return {
      tracks: [],
      albums: [],
      artists: [],
      error: 'Network error while querying Apple Music catalog.',
    };
  }
}

export async function fetchAppleMusicAlbumTracks(albumId: string): Promise<Track[]> {
  const rawId = albumId.replace(/^am-alb-/, '');
  if (!rawId) return [];
  try {
    const res = await fetch(`/api/apple-music/catalog/albums/${encodeURIComponent(rawId)}/tracks`);
    if (!res.ok) return [];
    const data = (await res.json()) as { tracks?: RawAppleCatalogTrack[] };
    return (data.tracks || []).map(mapAppleCatalogTrack);
  } catch {
    return [];
  }
}

export async function fetchAppleMusicArtistTopTracks(artistId: string): Promise<Track[]> {
  const rawId = artistId.replace(/^am-art-/, '');
  if (!rawId) return [];
  try {
    const res = await fetch(
      `/api/apple-music/catalog/artists/${encodeURIComponent(rawId)}/top-tracks`,
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { tracks?: RawAppleCatalogTrack[] };
    return (data.tracks || []).map(mapAppleCatalogTrack);
  } catch {
    return [];
  }
}

interface RawAppleLibrarySong {
  id: string;
  attributes?: {
    name?: string;
    artistName?: string;
    albumName?: string;
    durationInMillis?: number;
    releaseDate?: string;
    genreNames?: string[];
    artwork?: { url?: string };
    playParams?: { catalogId?: string; id?: string };
    previews?: { url?: string }[];
  };
}

function mapAppleLibrarySong(item: RawAppleLibrarySong): Track {
  const attr = item.attributes || {};
  const year = Number((attr.releaseDate || '2024').slice(0, 4)) || 2024;
  const catalogId = attr.playParams?.catalogId || attr.playParams?.id || item.id;
  return {
    id: `am-${catalogId}`,
    appleMusicId: catalogId,
    title: attr.name || 'Untitled',
    artist: attr.artistName || 'Unknown Artist',
    artistId: `am-art-${(attr.artistName || 'unknown').toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
    album: attr.albumName || 'Library',
    albumId: `am-alb-${(attr.albumName || 'library').toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
    artworkUrl: upgradeArtworkClient(attr.artwork?.url),
    accentHex: APPLE_ACCENT,
    durationSec: Math.max(15, Math.round((attr.durationInMillis || 180000) / 1000)),
    year,
    genre: attr.genreNames?.[0] || 'Apple Music',
    mood: 'Late Night',
    decade: deriveDecade(year),
    bpm: 112,
    bitrateLabel: 'Apple Music Lossless',
    previewUrl: attr.previews?.[0]?.url ?? null,
    source: 'apple',
  };
}

export async function fetchAppleMusicLibraryBundle(): Promise<{
  tracks: Track[];
  albums: Album[];
  playlists: Playlist[];
  error?: string;
}> {
  const [playlistsRes, songsRes, albumsRes] = await Promise.all([
    fetch('/api/apple-music/me/library/playlists?limit=50', { credentials: 'include' }).catch(() => null),
    fetch('/api/apple-music/me/library/songs?limit=50', { credentials: 'include' }).catch(() => null),
    fetch('/api/apple-music/me/library/albums?limit=30', { credentials: 'include' }).catch(() => null),
  ]);

  const tracks: Track[] = [];
  const albums: Album[] = [];
  const playlists: Playlist[] = [];
  let error: string | undefined;

  if (songsRes?.ok) {
    const data = (await songsRes.json().catch(() => null)) as { data?: RawAppleLibrarySong[] } | null;
    for (const s of data?.data || []) {
      if (s.id) tracks.push(mapAppleLibrarySong(s));
    }
  }

  if (albumsRes?.ok) {
    const data = (await albumsRes.json().catch(() => null)) as {
      data?: {
        id: string;
        attributes?: {
          name?: string;
          artistName?: string;
          releaseDate?: string;
          genreNames?: string[];
          artwork?: { url?: string };
        };
      }[];
    } | null;
    for (const alb of data?.data || []) {
      const attr = alb.attributes || {};
      albums.push({
        id: `am-alb-${alb.id}`,
        title: attr.name || 'Saved Album',
        artist: attr.artistName || 'Unknown Artist',
        artistId: `am-art-${(attr.artistName || 'artist').toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
        year: Number((attr.releaseDate || '2024').slice(0, 4)) || 2024,
        genre: attr.genreNames?.[0] || 'Apple Music',
        artworkUrl: upgradeArtworkClient(attr.artwork?.url),
        accentHex: APPLE_ACCENT,
        trackIds: [],
        source: 'apple',
      });
    }
  }

  if (playlistsRes?.ok) {
    const data = (await playlistsRes.json().catch(() => null)) as {
      data?: {
        id: string;
        attributes?: {
          name?: string;
          description?: { standard?: string };
          artwork?: { url?: string };
        };
      }[];
    } | null;
    for (const pl of data?.data || []) {
      const attr = pl.attributes || {};
      playlists.push({
        id: `am-pl-${pl.id}`,
        name: attr.name || 'Apple Music Playlist',
        description: attr.description?.standard || 'Apple Music library playlist synced to SONARA.',
        curator: 'Apple Music',
        artworkUrl: upgradeArtworkClient(attr.artwork?.url),
        accentHex: APPLE_ACCENT,
        trackIds: [],
        source: 'apple',
      });
    }
  } else if (playlistsRes && !playlistsRes.ok) {
    error = 'Could not load your Apple Music playlists. Try signing in again.';
  }

  return { tracks, albums, playlists, error };
}

export async function fetchAppleMusicPlaylistTracks(
  playlistId: string,
): Promise<{ tracks: Track[]; error?: string }> {
  const rawId = playlistId.replace(/^am-pl-/, '');
  if (!rawId) return { tracks: [], error: 'Invalid Apple Music playlist ID.' };
  try {
    const res = await fetch(
      `/api/apple-music/me/library/playlists/${encodeURIComponent(rawId)}/tracks?limit=100`,
      { credentials: 'include' },
    );
    if (!res.ok) {
      return { tracks: [], error: 'Connect your Apple Music account to open library playlists.' };
    }
    const data = (await res.json()) as { data?: RawAppleLibrarySong[] };
    const tracks = (data.data || []).filter((s) => s.id).map(mapAppleLibrarySong);
    return { tracks };
  } catch {
    return { tracks: [], error: 'Network error loading Apple Music playlist tracks.' };
  }
}
