import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Disc3,
  Heart,
  ListPlus,
  Loader2,
  Play,
  Plus,
  Shuffle,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type { Album, Artist, ArtworkShape, Track } from '../types/music';
import { formatDuration } from '../utils/musicLogic';
import { searchSpotifyCatalog } from '../lib/spotifyClient';
import { searchAppleMusicCatalog } from '../lib/appleMusicClient';
import { ArtworkImage } from './ArtworkImage';

interface ArtistViewProps {
  artist: Artist;
  tracks: Track[];
  albums: Album[];
  currentTrackId: string;
  likedTrackIds: Set<string>;
  artworkShape: ArtworkShape;
  spotifyConfigured?: boolean;
  onBack: () => void;
  onPlayTrack: (track: Track) => void;
  onPlayTrackList: (tracks: Track[], shuffle?: boolean) => void;
  onAddToQueue: (track: Track) => void;
  onToggleLike: (trackId: string, track?: Track) => void;
  onRegisterTracks: (incoming: Track[]) => void;
  onToggleFollow?: (artistId: string) => void;
  onOpenContextMenu?: (e: React.MouseEvent, track: Track) => void;
}

export function ArtistView({
  artist,
  tracks,
  albums,
  currentTrackId,
  likedTrackIds,
  artworkShape,
  spotifyConfigured = false,
  onBack,
  onPlayTrack,
  onPlayTrackList,
  onAddToQueue,
  onToggleLike,
  onRegisterTracks,
  onToggleFollow,
  onOpenContextMenu,
}: ArtistViewProps) {
  const [fetchedTracks, setFetchedTracks] = useState<
    Array<Track & { consensusScore?: number; platforms?: string[] }>
  >([]);
  const [fetchedAlbums, setFetchedAlbums] = useState<Album[]>([]);
  const [loading, setLoading] = useState(false);

  // Selected album state for viewing an album's full tracklist
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [albumTracks, setAlbumTracks] = useState<Track[]>([]);
  const [albumLoading, setAlbumLoading] = useState(false);

  const artistLower = artist.name.trim().toLowerCase();

  // Reset selected album if artist changes
  useEffect(() => {
    setSelectedAlbum(null);
    setAlbumTracks([]);
  }, [artist.id]);

  // Fetch cross-platform averaged popular tracks (Spotify + Apple Music + YouTube Music) & albums
  useEffect(() => {
    let cancelled = false;
    setFetchedTracks([]);
    setFetchedAlbums([]);
    setLoading(true);

    (async () => {
      try {
        const [consensusRes, spAlbumsRes, amAlbumsRes] = await Promise.all([
          fetch(`/api/artist/popular-tracks?artist=${encodeURIComponent(artist.name)}`)
            .then((r) => (r.ok ? r.json() : { tracks: [] }))
            .catch(() => ({ tracks: [] })),
          spotifyConfigured
            ? searchSpotifyCatalog(`artist:"${artist.name}"`, {
                limit: 15,
                types: 'album',
              }).catch(() => ({ tracks: [], albums: [], artists: [], playlists: [] }))
            : Promise.resolve({ tracks: [], albums: [], artists: [], playlists: [] }),
          searchAppleMusicCatalog(artist.name, { limit: 12 }).catch(() => ({
            tracks: [],
            albums: [],
          })),
        ]);

        if (cancelled) return;

        const ranked: Array<Track & { consensusScore?: number; platforms?: string[] }> =
          Array.isArray(consensusRes.tracks) ? consensusRes.tracks : [];

        if (ranked.length > 0) {
          onRegisterTracks(ranked);
          setFetchedTracks(ranked);
        }

        const collectedAlbums = [
          ...spAlbumsRes.albums.filter((a) => a.artist.toLowerCase().includes(artistLower)),
          ...amAlbumsRes.albums.filter((a) => a.artist.toLowerCase().includes(artistLower)),
        ];
        if (collectedAlbums.length > 0) {
          setFetchedAlbums(collectedAlbums);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [artist.id, artist.name, artistLower, spotifyConfigured, onRegisterTracks]);

  const artistTracks = useMemo(() => {
    const local = tracks.filter(
      (t) =>
        t.artistId === artist.id ||
        t.artist.toLowerCase() === artistLower ||
        t.artist.toLowerCase().includes(artistLower),
    );

    const seen = new Set<string>();
    const merged: Array<Track & { consensusScore?: number; platforms?: string[] }> = [];
    for (const trk of [...fetchedTracks, ...local]) {
      const key = `${trk.title.toLowerCase()}::${trk.artist.toLowerCase()}`;
      if (seen.has(trk.id) || seen.has(key)) continue;
      seen.add(trk.id);
      seen.add(key);
      merged.push(trk);
    }
    return merged;
  }, [tracks, fetchedTracks, artist.id, artistLower]);

  const artistAlbums = useMemo(() => {
    const local = albums.filter(
      (a) =>
        a.artistId === artist.id ||
        a.artist.toLowerCase() === artistLower ||
        a.artist.toLowerCase().includes(artistLower),
    );
    const seen = new Set<string>();
    const merged: Album[] = [];
    for (const alb of [...local, ...fetchedAlbums]) {
      const key = alb.title.toLowerCase();
      if (seen.has(alb.id) || seen.has(key)) continue;
      seen.add(alb.id);
      seen.add(key);
      merged.push(alb);
    }
    return merged;
  }, [albums, fetchedAlbums, artist.id, artistLower]);

  // Open an album and load its full tracklist
  const handleOpenAlbum = async (alb: Album) => {
    setSelectedAlbum(alb);
    const albLower = alb.title.trim().toLowerCase();

    const existing = artistTracks.filter(
      (t) =>
        t.albumId === alb.id ||
        t.album.trim().toLowerCase() === albLower ||
        t.album.trim().toLowerCase().includes(albLower),
    );
    setAlbumTracks(existing);
    setAlbumLoading(true);

    try {
      const collected: Track[] = [...existing];
      if (spotifyConfigured) {
        const sp = await searchSpotifyCatalog(`album:"${alb.title}" artist:"${artist.name}"`, {
          limit: 20,
          types: 'track',
        }).catch(() => ({ tracks: [], albums: [], artists: [], playlists: [] }));
        collected.push(
          ...sp.tracks.filter(
            (t) =>
              t.artist.toLowerCase().includes(artistLower) &&
              (t.album.toLowerCase().includes(albLower) ||
                albLower.includes(t.album.toLowerCase())),
          ),
        );
      }

      if (collected.length <= existing.length) {
        const am = await searchAppleMusicCatalog(`${artist.name} ${alb.title}`, {
          limit: 20,
        }).catch(() => ({ tracks: [], albums: [] }));
        collected.push(
          ...am.tracks.filter(
            (t) =>
              t.artist.toLowerCase().includes(artistLower) &&
              (t.album.toLowerCase().includes(albLower) ||
                albLower.includes(t.album.toLowerCase())),
          ),
        );
      }

      const seen = new Set<string>();
      const deduped: Track[] = [];
      for (const trk of collected) {
        const key = `${trk.title.toLowerCase()}::${trk.artist.toLowerCase()}`;
        if (seen.has(trk.id) || seen.has(key)) continue;
        seen.add(trk.id);
        seen.add(key);
        deduped.push(trk);
      }

      if (deduped.length > 0) {
        onRegisterTracks(deduped);
        setAlbumTracks(deduped);
      }
    } finally {
      setAlbumLoading(false);
    }
  };

  // Dedicated Album Detail View when an album card is clicked
  if (selectedAlbum) {
    const albAccent = selectedAlbum.accentHex || albumTracks[0]?.accentHex || '#FF4D00';
    return (
      <section aria-label={`${selectedAlbum.title} album`} className="space-y-8">
        <div>
          <button
            type="button"
            onClick={() => setSelectedAlbum(null)}
            className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] inline-flex items-center gap-2 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to {artist.name}</span>
          </button>
        </div>

        {/* Album Header */}
        <div
          className="relative overflow-hidden sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] p-6 sm:p-8 lg:p-10"
          style={{
            background: `linear-gradient(135deg, var(--sonara-surface) 20%, ${albAccent}28 100%)`,
          }}
        >
          <div className="relative z-10 flex flex-col sm:flex-row sm:items-center gap-6 sm:gap-8">
            <ArtworkImage
              src={selectedAlbum.artworkUrl}
              alt={selectedAlbum.title}
              accentHex={albAccent}
              shape={artworkShape}
              className="w-32 h-32 sm:w-44 sm:h-44 shrink-0 border border-white/15 shadow-2xl"
            />

            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--sonara-text-muted)]">
                <span className="uppercase tracking-wider font-semibold text-[var(--sonara-accent)]">
                  Album
                </span>
                <span>· {selectedAlbum.year}</span>
                <span>· {selectedAlbum.genre}</span>
                {albumTracks.length > 0 && (
                  <span>
                    · {albumTracks.length} {albumTracks.length === 1 ? 'track' : 'tracks'}
                  </span>
                )}
              </div>

              <h1 className="font-display text-3xl sm:text-5xl font-semibold tracking-tight truncate">
                {selectedAlbum.title}
              </h1>

              <p className="text-sm text-[var(--sonara-text-muted)]">{artist.name}</p>

              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={albumTracks.length === 0}
                  onClick={() => onPlayTrackList(albumTracks, false)}
                  className="px-5 py-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-40 whitespace-nowrap"
                  style={{
                    backgroundColor: 'var(--sonara-accent)',
                    color: 'var(--sonara-accent-contrast)',
                  }}
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Play Album</span>
                </button>

                <button
                  type="button"
                  disabled={albumTracks.length === 0}
                  onClick={() => onPlayTrackList(albumTracks, true)}
                  className="px-4 py-2.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface-elevated)] hover:opacity-90 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>Shuffle</span>
                </button>

                <button
                  type="button"
                  disabled={albumTracks.length === 0}
                  onClick={() => albumTracks.forEach((t) => onAddToQueue(t))}
                  className="px-4 py-2.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-bg)]/70 hover:bg-[var(--sonara-surface-elevated)] disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ListPlus className="w-3.5 h-3.5" />
                  <span>Queue All</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Album Tracklist */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold tracking-tight">Tracklist</h2>
            {albumLoading && (
              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--sonara-text-muted)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--sonara-accent)]" />
                <span>Loading album tracks...</span>
              </span>
            )}
          </div>

          {albumLoading && albumTracks.length === 0 ? (
            <div className="p-10 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] flex items-center justify-center gap-2.5 text-sm text-[var(--sonara-text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--sonara-accent)]" />
              <span>Loading tracks for {selectedAlbum.title}...</span>
            </div>
          ) : albumTracks.length === 0 ? (
            <div className="p-8 text-center sonara-radius border border-dashed border-[var(--sonara-border)] text-sm text-[var(--sonara-text-muted)]">
              No tracks were returned for {selectedAlbum.title}.
            </div>
          ) : (
            <div className="sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] overflow-hidden divide-y divide-[var(--sonara-border)]">
              {albumTracks.map((trk, idx) => {
                const active = trk.id === currentTrackId;
                const liked = likedTrackIds.has(trk.id);
                return (
                  <div
                    key={`${trk.id}-${idx}`}
                    onContextMenu={(e) => onOpenContextMenu?.(e, trk)}
                    className="flex items-center gap-4 px-5 py-3 hover:bg-[var(--sonara-surface-elevated)] transition-colors group"
                  >
                    <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)] w-5 text-right shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>

                    <button
                      type="button"
                      onClick={() => onPlayTrack(trk)}
                      aria-label={`Play ${trk.title}`}
                      className="relative shrink-0"
                    >
                      <ArtworkImage
                        src={trk.artworkUrl || selectedAlbum.artworkUrl}
                        alt={trk.title}
                        accentHex={trk.accentHex}
                        shape={artworkShape}
                        className="w-11 h-11"
                      />
                      <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 rounded-md flex items-center justify-center transition-opacity">
                        <Play className="w-4 h-4 text-white fill-current" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onPlayTrack(trk)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div
                        className="text-sm font-medium truncate"
                        style={active ? { color: 'var(--sonara-accent)' } : undefined}
                      >
                        {trk.title}
                      </div>
                      <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                        {trk.artist}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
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
                    </div>

                    <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)] w-11 text-right shrink-0">
                      {formatDuration(trk.durationSec)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    );
  }

  const heroAccent = artistTracks[0]?.accentHex || '#FF4D00';
  const heroArt = artist.artworkUrl || artistTracks[0]?.artworkUrl || '';

  return (
    <section aria-label={`${artist.name} artist profile`} className="space-y-8">
      {/* Back Button */}
      <div>
        <button
          type="button"
          onClick={onBack}
          className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] inline-flex items-center gap-2 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>
      </div>

      {/* Editorial Artist Hero */}
      <div
        className="relative overflow-hidden sonara-radius sonara-glass-card border border-[var(--sonara-border)] bg-[var(--sonara-surface)] p-6 sm:p-8 lg:p-10"
        style={{
          background: `linear-gradient(135deg, var(--sonara-surface) 15%, ${heroAccent}30 100%)`,
        }}
      >
        {/* Blurred Full-Bleed Artwork Ambient Glow */}
        {heroArt && (
          <img
            src={heroArt}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-16 w-80 h-80 sm:w-[28rem] sm:h-[28rem] object-cover rounded-full blur-3xl sonara-hero-aura select-none"
          />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent"
        />

        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center gap-6 sm:gap-8">
          <ArtworkImage
            src={heroArt}
            alt={artist.name}
            accentHex={heroAccent}
            shape="circle"
            className="w-28 h-28 sm:w-36 sm:h-36 shrink-0 border-2 border-white/15 shadow-2xl"
          />

          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--sonara-text-muted)]">
              <span className="uppercase tracking-wider font-semibold text-[var(--sonara-accent)]">
                Artist
              </span>
              {artist.genre && <span>· {artist.genre}</span>}
              {artist.monthlyListeners && <span>· {artist.monthlyListeners}</span>}
            </div>

            <h1 className="font-display text-3xl sm:text-5xl font-semibold tracking-tight truncate">
              {artist.name}
            </h1>

            {artist.bio && (
              <p className="text-xs sm:text-sm text-[var(--sonara-text-muted)] max-w-2xl leading-relaxed">
                {artist.bio}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="button"
                disabled={artistTracks.length === 0}
                onClick={() => onPlayTrackList(artistTracks, false)}
                className="px-5 py-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-40 whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--sonara-accent)',
                  color: 'var(--sonara-accent-contrast)',
                }}
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Play Top Tracks</span>
              </button>

              <button
                type="button"
                disabled={artistTracks.length === 0}
                onClick={() => onPlayTrackList(artistTracks, true)}
                className="px-4 py-2.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface-elevated)] hover:opacity-90 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Shuffle</span>
              </button>

              {onToggleFollow && (
                <button
                  type="button"
                  onClick={() => onToggleFollow(artist.id)}
                  className="px-4 py-2.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-bg)]/70 hover:bg-[var(--sonara-surface-elevated)] inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {artist.followed ? (
                    <>
                      <UserCheck className="w-3.5 h-3.5 text-[var(--sonara-accent)]" />
                      <span>Following</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Follow</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Popular Tracks */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold tracking-tight">Popular Tracks</h2>
          {loading && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--sonara-text-muted)]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--sonara-accent)]" />
              <span>Fetching catalog...</span>
            </span>
          )}
        </div>

        {loading && artistTracks.length === 0 ? (
          <div className="p-10 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] flex items-center justify-center gap-2.5 text-sm text-[var(--sonara-text-muted)]">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--sonara-accent)]" />
            <span>Loading {artist.name} tracks...</span>
          </div>
        ) : artistTracks.length === 0 ? (
          <div className="p-8 text-center sonara-radius border border-dashed border-[var(--sonara-border)] text-sm text-[var(--sonara-text-muted)]">
            No tracks found for {artist.name} right now.
          </div>
        ) : (
          <div className="sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] overflow-hidden divide-y divide-[var(--sonara-border)]">
            {artistTracks.slice(0, 15).map((trk, idx) => {
              const active = trk.id === currentTrackId;
              const liked = likedTrackIds.has(trk.id);
              return (
                <div
                  key={`${trk.id}-${idx}`}
                  onContextMenu={(e) => onOpenContextMenu?.(e, trk)}
                  className="flex items-center gap-4 px-5 py-3 hover:bg-[var(--sonara-surface-elevated)] transition-colors group"
                >:
                  {active ? (
                    <span
                      aria-label="Currently playing"
                      className="w-5 h-3.5 flex items-end justify-end gap-[2px] shrink-0"
                    >
                      <span
                        className="w-[3px] h-full rounded-full sonara-eq-bar-1"
                        style={{ backgroundColor: 'var(--sonara-accent)' }}
                      />
                      <span
                        className="w-[3px] h-full rounded-full sonara-eq-bar-2"
                        style={{ backgroundColor: 'var(--sonara-accent)' }}
                      />
                      <span
                        className="w-[3px] h-full rounded-full sonara-eq-bar-3"
                        style={{ backgroundColor: 'var(--sonara-accent)' }}
                      />
                    </span>
                  ) : (
                    <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)] w-5 text-right shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => onPlayTrack(trk)}
                    aria-label={`Play ${trk.title}`}
                    className="relative shrink-0"
                  >
                    <ArtworkImage
                      src={trk.artworkUrl}
                      alt={trk.title}
                      accentHex={trk.accentHex}
                      shape={artworkShape}
                      className="w-11 h-11"
                    />
                    <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 rounded-md flex items-center justify-center transition-opacity">
                      <Play className="w-4 h-4 text-white fill-current" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onPlayTrack(trk)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div
                      className="text-sm font-medium truncate"
                      style={active ? { color: 'var(--sonara-accent)' } : undefined}
                    >
                      {trk.title}
                    </div>
                    <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                      {trk.album} · {trk.year}
                    </div>
                  </button>

                  {trk.platforms && trk.platforms.length > 0 && (
                    <span className="hidden md:inline text-[10px] font-mono-tabular px-2 py-0.5 rounded bg-[var(--sonara-bg)] border border-[var(--sonara-border)] text-[var(--sonara-text-muted)] shrink-0">
                      {trk.platforms.join(' · ')}
                    </span>
                  )}

                  <div className="flex items-center gap-1 shrink-0">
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
                  </div>

                  <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)] w-11 text-right shrink-0">
                    {formatDuration(trk.durationSec)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Discography / Albums */}
      {artistAlbums.length > 0 && (
        <div className="space-y-4">
          <h2 className="font-display text-xl font-semibold tracking-tight flex items-center gap-2">
            <Disc3 className="w-4 h-4 text-[var(--sonara-accent)]" />
            <span>Albums &amp; Releases</span>
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {artistAlbums.map((alb) => (
              <button
                key={alb.id}
                type="button"
                onClick={() => void handleOpenAlbum(alb)}
                className="group text-left p-3.5 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] transition-colors space-y-2.5 cursor-pointer"
              >
                <ArtworkImage
                  src={alb.artworkUrl}
                  alt={alb.title}
                  accentHex={alb.accentHex}
                  shape={artworkShape}
                  className="w-full aspect-square transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <div>
                  <div className="font-display text-sm font-semibold truncate group-hover:underline">
                    {alb.title}
                  </div>
                  <div className="text-xs text-[var(--sonara-text-muted)]">
                    {alb.year} · {alb.genre}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}