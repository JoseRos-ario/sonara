import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Disc3,
  Heart,
  Loader2,
  Play,
  Plus,
  Search as SearchIcon,
  UserRound,
  X,
} from 'lucide-react';
import type { Album, Artist, ArtworkShape, Playlist, Track } from '../types/music';
import { filterAndSortTracks, formatDuration } from '../utils/musicLogic';
import {
  fetchSpotifyAlbumTracks,
  fetchSpotifyArtistTopTracks,
  searchSpotifyCatalog,
} from '../lib/spotifyClient';
import {
  fetchAppleMusicAlbumTracks,
  fetchAppleMusicArtistTopTracks,
  searchAppleMusicCatalog,
} from '../lib/appleMusicClient';
import { ArtworkImage } from './ArtworkImage';

interface SearchViewProps {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  artworkShape: ArtworkShape;
  spotifyConfigured: boolean;
  spotifyConnected: boolean;
  appleConnected?: boolean;
  onOpenSpotifyConnect: () => void;
  onPlayTrack: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onToggleLike: (trackId: string, track?: Track) => void;
  onOpenPlaylist: (playlistId: string, externalPlaylist?: Playlist) => void;
  onOpenContextMenu?: (e: React.MouseEvent, track: Track) => void;
}

const QUICK_SEARCH_TERMS = [
  'Daft Punk',
  'Frank Ocean',
  'SZA',
  'Radiohead',
  'Tame Impala',
  'Bad Bunny',
];

export function SearchView({
  tracks,
  albums,
  artists,
  playlists,
  likedTrackIds,
  artworkShape,
  spotifyConfigured,
  spotifyConnected,
  appleConnected = false,
  onOpenSpotifyConnect,
  onPlayTrack,
  onAddToQueue,
  onToggleLike,
  onOpenPlaylist,
  onOpenContextMenu,
}: SearchViewProps) {
  const [query, setQuery] = useState('');
  const [catalogSource, setCatalogSource] = useState<'all' | 'apple' | 'spotify'>('all');
  const [tab, setTab] = useState<'all' | 'tracks' | 'albums' | 'artists' | 'playlists'>('all');

  const [spotifyTracks, setSpotifyTracks] = useState<Track[]>([]);
  const [spotifyAlbums, setSpotifyAlbums] = useState<Album[]>([]);
  const [spotifyArtists, setSpotifyArtists] = useState<Artist[]>([]);
  const [spotifyPlaylists, setSpotifyPlaylists] = useState<Playlist[]>([]);
  const [totalSpotifyTracks, setTotalSpotifyTracks] = useState(0);

  const [appleTracks, setAppleTracks] = useState<Track[]>([]);
  const [appleAlbums, setAppleAlbums] = useState<Album[]>([]);
  const [appleArtists, setAppleArtists] = useState<Artist[]>([]);

  const [searchingCatalog, setSearchingCatalog] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [drilldown, setDrilldown] = useState<{
    kind: 'album' | 'artist';
    provider: 'spotify' | 'apple';
    title: string;
    subtitle: string;
    artworkUrl: string;
    loading: boolean;
    tracks: Track[];
  } | null>(null);

  const searchSeqRef = useRef(0);
  const canQuerySpotify = spotifyConfigured || spotifyConnected;

  const executeCatalogSearch = async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (trimmed.length < 2) {
      setSpotifyTracks([]);
      setSpotifyAlbums([]);
      setSpotifyArtists([]);
      setSpotifyPlaylists([]);
      setTotalSpotifyTracks(0);
      setAppleTracks([]);
      setAppleAlbums([]);
      setAppleArtists([]);
      setSearchError(null);
      setSearchingCatalog(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    setSearchingCatalog(true);
    setSearchError(null);

    const shouldQuerySpotify =
      canQuerySpotify && (catalogSource === 'all' || catalogSource === 'spotify');
    const shouldQueryApple = catalogSource === 'all' || catalogSource === 'apple';

    const [spRes, amRes] = await Promise.all([
      shouldQuerySpotify
        ? searchSpotifyCatalog(trimmed, {
            limit: 10,
            offset: 0,
            types: 'track,album,artist,playlist',
          })
        : Promise.resolve(null),
      shouldQueryApple
        ? searchAppleMusicCatalog(trimmed, { limit: 12 })
        : Promise.resolve(null),
    ]);

    if (seq !== searchSeqRef.current) return;

    if (spRes) {
      setSpotifyTracks(spRes.tracks);
      setSpotifyAlbums(spRes.albums);
      setSpotifyArtists(spRes.artists);
      setSpotifyPlaylists(spRes.playlists);
      setTotalSpotifyTracks(spRes.totalTracks);
    } else {
      setSpotifyTracks([]);
      setSpotifyAlbums([]);
      setSpotifyArtists([]);
      setSpotifyPlaylists([]);
      setTotalSpotifyTracks(0);
    }

    if (amRes) {
      setAppleTracks(amRes.tracks);
      setAppleAlbums(amRes.albums);
      setAppleArtists(amRes.artists);
    } else {
      setAppleTracks([]);
      setAppleAlbums([]);
      setAppleArtists([]);
    }

    const combinedErr =
      (catalogSource === 'spotify' ? spRes?.error : null) ||
      (catalogSource === 'apple' ? amRes?.error : null) ||
      (spRes?.error && amRes?.error ? spRes.error : null);
    setSearchError(combinedErr || null);
    setSearchingCatalog(false);
  };

  useEffect(() => {
    if (query.trim().length < 2) {
      setSpotifyTracks([]);
      setSpotifyAlbums([]);
      setSpotifyArtists([]);
      setSpotifyPlaylists([]);
      setTotalSpotifyTracks(0);
      setAppleTracks([]);
      setAppleAlbums([]);
      setAppleArtists([]);
      setSearchError(null);
      setSearchingCatalog(false);
      return;
    }
    const timer = window.setTimeout(() => {
      void executeCatalogSearch(query);
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, catalogSource, canQuerySpotify]);

  const handleLoadMoreTracks = async () => {
    if (!canQuerySpotify || loadingMore || query.trim().length < 2) return;
    setLoadingMore(true);
    const res = await searchSpotifyCatalog(query.trim(), {
      types: 'track',
      limit: 10,
      offset: spotifyTracks.length,
    });
    if (!res.error && res.tracks.length > 0) {
      setSpotifyTracks((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        const added = res.tracks.filter((t) => {
          if (seen.has(t.id)) return false;
          seen.add(t.id);
          return true;
        });
        return [...prev, ...added];
      });
      setTotalSpotifyTracks(res.totalTracks);
    }
    setLoadingMore(false);
  };

  const handleOpenAlbum = async (album: Album) => {
    if (album.source === 'spotify' || album.source === 'apple') {
      setDrilldown({
        kind: 'album',
        provider: album.source,
        title: album.title,
        subtitle: `${album.artist} · ${album.year}`,
        artworkUrl: album.artworkUrl,
        loading: true,
        tracks: [],
      });
      const fetched =
        album.source === 'apple'
          ? await fetchAppleMusicAlbumTracks(album.id)
          : await fetchSpotifyAlbumTracks(album.id);
      setDrilldown((prev) => (prev ? { ...prev, loading: false, tracks: fetched } : null));
      return;
    }
    const localTracks = tracks.filter((t) => album.trackIds.includes(t.id));
    if (localTracks[0]) onPlayTrack(localTracks[0]);
  };

  const handleOpenArtist = async (artist: Artist) => {
    if (artist.source === 'spotify' || artist.source === 'apple') {
      setDrilldown({
        kind: 'artist',
        provider: artist.source,
        title: artist.name,
        subtitle: `${artist.genre} · ${artist.monthlyListeners}`,
        artworkUrl: artist.artworkUrl,
        loading: true,
        tracks: [],
      });
      const fetched =
        artist.source === 'apple'
          ? await fetchAppleMusicArtistTopTracks(artist.id)
          : await fetchSpotifyArtistTopTracks(artist.id);
      setDrilldown((prev) => (prev ? { ...prev, loading: false, tracks: fetched } : null));
      return;
    }
    const artistTrack = tracks.find((t) => t.artistId === artist.id || t.artist === artist.name);
    if (artistTrack) onPlayTrack(artistTrack);
  };

  const q = query.trim().toLowerCase();
  const localTracks =
    catalogSource === 'all' ? filterAndSortTracks(tracks, { query }) : [];
  const seenTrackIds = new Set<string>();
  const combinedRemoteTracks =
    catalogSource === 'apple'
      ? appleTracks
      : catalogSource === 'spotify'
        ? spotifyTracks
        : [...appleTracks, ...spotifyTracks];
  const matchedTracks = [...combinedRemoteTracks, ...localTracks].filter((t) => {
    if (seenTrackIds.has(t.id)) return false;
    seenTrackIds.add(t.id);
    return true;
  });

  const localAlbums =
    catalogSource === 'all'
      ? albums.filter(
          (a) =>
            !q ||
            a.title.toLowerCase().includes(q) ||
            a.artist.toLowerCase().includes(q) ||
            a.genre.toLowerCase().includes(q),
        )
      : [];
  const seenAlbumIds = new Set<string>();
  const combinedRemoteAlbums =
    catalogSource === 'apple'
      ? appleAlbums
      : catalogSource === 'spotify'
        ? spotifyAlbums
        : [...appleAlbums, ...spotifyAlbums];
  const matchedAlbums = [...combinedRemoteAlbums, ...localAlbums].filter((a) => {
    if (seenAlbumIds.has(a.id)) return false;
    seenAlbumIds.add(a.id);
    return true;
  });

  const localArtists =
    catalogSource === 'all'
      ? artists.filter(
          (a) => !q || a.name.toLowerCase().includes(q) || a.genre.toLowerCase().includes(q),
        )
      : [];
  const seenArtistIds = new Set<string>();
  const combinedRemoteArtists =
    catalogSource === 'apple'
      ? appleArtists
      : catalogSource === 'spotify'
        ? spotifyArtists
        : [...appleArtists, ...spotifyArtists];
  const matchedArtists = [...combinedRemoteArtists, ...localArtists].filter((a) => {
    if (seenArtistIds.has(a.id)) return false;
    seenArtistIds.add(a.id);
    return true;
  });

  const localPlaylists = playlists.filter((p) => {
    if (catalogSource === 'apple' && p.source !== 'apple') return false;
    if (catalogSource === 'spotify' && p.source !== 'spotify') return false;
    return !q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
  });
  const seenPlaylistIds = new Set<string>();
  const matchedPlaylists = [
    ...(catalogSource === 'apple' ? [] : spotifyPlaylists),
    ...localPlaylists,
  ].filter((p) => {
    if (seenPlaylistIds.has(p.id)) return false;
    seenPlaylistIds.add(p.id);
    return true;
  });

  const hasMoreSpotifyTracks =
    canQuerySpotify &&
    catalogSource !== 'apple' &&
    q.length >= 2 &&
    spotifyTracks.length > 0 &&
    spotifyTracks.length < totalSpotifyTracks;

  return (
    <section aria-label="Search music catalog" className="space-y-7">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight">Search</h1>
            <p className="text-sm text-[var(--sonara-text-muted)] mt-1">
              {canQuerySpotify
                ? 'Search across Apple Music and Spotify catalogs in one studio.'
                : 'Search millions of songs, albums, and artists across the live Apple Music catalog.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Catalog Source Switcher */}
            <div
              role="tablist"
              aria-label="Music catalog source"
              data-testid="search-catalog-switcher"
              className="inline-flex p-0.5 rounded-lg bg-[var(--sonara-surface)] border border-[var(--sonara-border)]"
            >
              {(
                [
                  { id: 'all', label: 'All Catalogs' },
                  { id: 'apple', label: 'Apple Music' },
                  ...(canQuerySpotify ? [{ id: 'spotify', label: 'Spotify' }] : []),
                ] as const
              ).map((src) => (
                <button
                  key={src.id}
                  type="button"
                  role="tab"
                  aria-selected={catalogSource === src.id}
                  onClick={() => setCatalogSource(src.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    catalogSource === src.id
                      ? src.id === 'apple'
                        ? 'bg-[#FA243C] text-white'
                        : src.id === 'spotify'
                          ? 'bg-[#1DB954] text-black'
                          : 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                      : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>

            {!spotifyConnected && !appleConnected && (
              <button
                type="button"
                onClick={onOpenSpotifyConnect}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text)] transition-colors whitespace-nowrap"
              >
                Connect Spotify / Apple Music
              </button>
            )}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void executeCatalogSearch(query);
          }}
          className="relative max-w-2xl"
        >
          <SearchIcon className="w-4 h-4 text-[var(--sonara-text-muted)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            role="searchbox"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              catalogSource === 'apple'
                ? 'Search any song, artist, or album on Apple Music...'
                : catalogSource === 'spotify'
                  ? 'Search any song, artist, album, or playlist on Spotify...'
                  : 'Search any song, artist, or album across Apple Music & Spotify...'
            }
            aria-label="Search music catalog"
            className="w-full pl-11 pr-10 py-3 rounded-xl border border-[var(--sonara-border)] bg-[var(--sonara-surface)] text-sm text-[var(--sonara-text)] placeholder:text-[var(--sonara-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--sonara-accent)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setDrilldown(null);
              }}
              aria-label="Clear search query"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </form>

        {!query.trim() && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[var(--sonara-text-muted)]">Try searching:</span>
            {QUICK_SEARCH_TERMS.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => setQuery(term)}
                className="px-3 py-1 rounded-lg text-xs border border-[var(--sonara-border)] bg-[var(--sonara-surface)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:border-[var(--sonara-accent)] transition-colors"
              >
                {term}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All Results' },
              {
                id: 'tracks',
                label: `Tracks (${totalSpotifyTracks > matchedTracks.length && q.length >= 2 ? `${matchedTracks.length}+` : matchedTracks.length})`,
              },
              { id: 'albums', label: `Albums (${matchedAlbums.length})` },
              { id: 'artists', label: `Artists (${matchedArtists.length})` },
              { id: 'playlists', label: `Playlists (${matchedPlaylists.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                tab === item.id
                  ? 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                  : 'bg-[var(--sonara-surface)] border border-[var(--sonara-border)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
              }`}
            >
              {item.label}
            </button>
          ))}
          {searchingCatalog && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--sonara-text-muted)] ml-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>
                {catalogSource === 'apple'
                  ? 'Searching Apple Music...'
                  : catalogSource === 'spotify'
                    ? 'Searching Spotify...'
                    : 'Searching catalogs...'}
              </span>
            </span>
          )}
        </div>

        {searchError && (
          <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200">
            {searchError}
          </div>
        )}
      </div>

      {/* Interactive Spotify Album / Artist Drill-Down Panel */}
      {drilldown && (
        <div className="sonara-radius border border-[var(--sonara-accent)]/50 bg-[var(--sonara-surface)] overflow-hidden">
          <div className="p-5 flex items-center justify-between gap-4 border-b border-[var(--sonara-border)]">
            <div className="flex items-center gap-4 min-w-0">
              <ArtworkImage
                src={drilldown.artworkUrl}
                alt={drilldown.title}
                shape={drilldown.kind === 'artist' ? 'circle' : artworkShape}
                className="w-16 h-16 shrink-0"
              />
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[var(--sonara-accent)] flex items-center gap-1.5">
                  {drilldown.kind === 'album' ? (
                    <Disc3 className="w-3.5 h-3.5" />
                  ) : (
                    <UserRound className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {drilldown.provider === 'apple' ? 'Apple Music ' : 'Spotify '}
                    {drilldown.kind === 'album' ? 'Album Tracklist' : 'Artist Top Tracks'}
                  </span>
                </div>
                <h2 className="font-display text-xl font-semibold truncate">{drilldown.title}</h2>
                <p className="text-xs text-[var(--sonara-text-muted)] truncate">
                  {drilldown.subtitle}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDrilldown(null)}
              aria-label="Close detail panel"
              className="p-2 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {drilldown.loading ? (
            <div className="p-8 flex items-center justify-center gap-2 text-xs text-[var(--sonara-text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>
                Loading tracks from {drilldown.provider === 'apple' ? 'Apple Music' : 'Spotify'}...
              </span>
            </div>
          ) : drilldown.tracks.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--sonara-text-muted)]">
              No tracks were returned for this selection.
            </div>
          ) : (
            <div className="divide-y divide-[var(--sonara-border)] max-h-96 overflow-y-auto">
              {drilldown.tracks.map((trk, idx) => {
                const liked = likedTrackIds.has(trk.id);
                return (
                  <div
                    key={`${trk.id}-${idx}`}
                    onContextMenu={(e) => onOpenContextMenu?.(e, trk)}
                    className="flex items-center gap-3.5 px-5 py-2.5 hover:bg-[var(--sonara-surface-elevated)] transition-colors"
                  >
                    <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)] w-5">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <button
                      type="button"
                      onClick={() => onPlayTrack(trk)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="text-sm font-medium truncate">{trk.title}</div>
                      <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                        {trk.artist} · {trk.album}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleLike(trk.id, trk)}
                      aria-label={liked ? `Unlike ${trk.title}` : `Like ${trk.title}`}
                      className="p-1.5 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                    >
                      <Heart
                        className="w-4 h-4"
                        style={liked ? { color: 'var(--sonara-accent)' } : undefined}
                        fill={liked ? 'currentColor' : 'none'}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddToQueue(trk)}
                      aria-label={`Add ${trk.title} to queue`}
                      className="p-1.5 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                    <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)] w-10 text-right">
                      {formatDuration(trk.durationSec)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tracks */}
      {(tab === 'all' || tab === 'tracks') && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-semibold">Tracks</h2>
            {q.length >= 2 && totalSpotifyTracks > 0 && (
              <span className="text-xs text-[var(--sonara-text-muted)] font-mono-tabular">
                {totalSpotifyTracks.toLocaleString()} matches on Spotify
              </span>
            )}
          </div>

          {matchedTracks.length === 0 ? (
            <div className="p-8 text-center rounded-xl border border-dashed border-[var(--sonara-border)] text-sm text-[var(--sonara-text-muted)]">
              {searchingCatalog
                ? `Searching for “${query}”...`
                : `No tracks matched “${query}”. Try another song, artist, or album.`}
            </div>
          ) : (
            <>
              <div className="sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] divide-y divide-[var(--sonara-border)]">
                {matchedTracks.slice(0, tab === 'all' ? 10 : matchedTracks.length).map((trk) => {
                  const liked = likedTrackIds.has(trk.id);
                  return (
                    <div
                      key={trk.id}
                      onContextMenu={(e) => onOpenContextMenu?.(e, trk)}
                      className="flex items-center gap-3.5 px-4 py-3 hover:bg-[var(--sonara-surface-elevated)] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onPlayTrack(trk)}
                        aria-label={`Play ${trk.title}`}
                        className="shrink-0"
                      >
                        <ArtworkImage
                          src={trk.artworkUrl}
                          alt={trk.title}
                          accentHex={trk.accentHex}
                          shape={artworkShape}
                          className="w-10 h-10"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onPlayTrack(trk)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="text-sm font-medium truncate">{trk.title}</div>
                        <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                          {trk.artist} · {trk.album} ·{' '}
                          {trk.source === 'apple'
                            ? appleConnected
                              ? 'Apple Music'
                              : trk.previewUrl
                                ? 'Apple Music · Preview'
                                : 'Apple Music'
                            : trk.source === 'spotify'
                              ? trk.previewUrl
                                ? 'Spotify · 30s Preview'
                                : 'Spotify'
                              : trk.genre}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleLike(trk.id, trk)}
                        aria-label={liked ? `Unlike ${trk.title}` : `Like ${trk.title}`}
                        className="p-2 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                      >
                        <Heart
                          className="w-4 h-4"
                          style={liked ? { color: 'var(--sonara-accent)' } : undefined}
                          fill={liked ? 'currentColor' : 'none'}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddToQueue(trk)}
                        aria-label={`Add ${trk.title} to queue`}
                        className="p-2 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                      <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)] w-10 text-right">
                        {formatDuration(trk.durationSec)}
                      </span>
                    </div>
                  );
                })}
              </div>

              {tab === 'all' && matchedTracks.length > 10 && (
                <button
                  type="button"
                  onClick={() => setTab('tracks')}
                  className="text-xs font-medium text-[var(--sonara-accent)] hover:underline"
                >
                  View all {matchedTracks.length} loaded tracks →
                </button>
              )}

              {tab === 'tracks' && hasMoreSpotifyTracks && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={handleLoadMoreTracks}
                    disabled={loadingMore}
                    className="px-4 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    {loadingMore ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Loading more tracks...</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5" />
                        <span>Load More Tracks</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Albums */}
      {(tab === 'all' || tab === 'albums') && matchedAlbums.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-display text-lg font-semibold">Albums</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {matchedAlbums.slice(0, tab === 'all' ? 5 : 20).map((album) => (
              <button
                key={album.id}
                type="button"
                onClick={() => handleOpenAlbum(album)}
                className="text-left p-3.5 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] transition-colors space-y-3"
              >
                <ArtworkImage
                  src={album.artworkUrl}
                  alt={album.title}
                  accentHex={album.accentHex}
                  shape={artworkShape}
                  className="w-full aspect-square"
                />
                <div>
                  <div className="text-sm font-semibold truncate">{album.title}</div>
                  <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                    {album.artist} · {album.year}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Artists */}
      {(tab === 'all' || tab === 'artists') && matchedArtists.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-display text-lg font-semibold">Artists</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {matchedArtists.slice(0, tab === 'all' ? 5 : 20).map((artist) => (
              <button
                key={artist.id}
                type="button"
                onClick={() => handleOpenArtist(artist)}
                className="text-left p-4 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] transition-colors space-y-3"
              >
                <ArtworkImage
                  src={artist.artworkUrl}
                  alt={artist.name}
                  shape="circle"
                  className="w-24 h-24 mx-auto"
                />
                <div className="text-center">
                  <div className="text-sm font-semibold truncate">{artist.name}</div>
                  <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                    {artist.genre}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Playlists */}
      {(tab === 'all' || tab === 'playlists') && matchedPlaylists.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-display text-lg font-semibold">Playlists</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {matchedPlaylists.slice(0, tab === 'all' ? 8 : 24).map((pl) => {
              const count = pl.totalTracks ?? pl.trackIds.length;
              return (
                <button
                  key={pl.id}
                  type="button"
                  role="menuitem"
                  aria-label={`${pl.name} by ${pl.curator}`}
                  tabIndex={0}
                  onClick={() => onOpenPlaylist(pl.id, pl)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenPlaylist(pl.id, pl);
                    }
                  }}
                  className="flex items-center gap-3.5 p-3.5 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <ArtworkImage
                    src={pl.artworkUrl}
                    alt={pl.name}
                    accentHex={pl.accentHex}
                    shape={artworkShape}
                    className="w-14 h-14 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">{pl.name}</div>
                    <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                      {pl.curator}
                      {count > 0 ? ` · ${count} tracks` : ''}
                    </div>
                  </div>
                  <Play className="w-4 h-4 text-[var(--sonara-accent)] shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
