import { useState } from 'react';
import { Grid2x2, Heart, List, Play, Plus, Search } from 'lucide-react';
import type {
  Album,
  Artist,
  ArtworkShape,
  HistoryEntry,
  Playlist,
  Track,
  UserPreferences,
} from '../types/music';
import { filterAndSortTracks, formatDuration } from '../utils/musicLogic';
import { ArtworkImage } from './ArtworkImage';

interface LibraryViewProps {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  history: HistoryEntry[];
  preferences: UserPreferences;
  artworkShape: ArtworkShape;
  spotifyConnected?: boolean;
  onConnectSpotify?: () => void;
  onPlayTrack: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onToggleLike: (trackId: string) => void;
  onOpenPlaylist: (playlistId: string) => void;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
}

export function LibraryView({
  tracks,
  albums,
  artists,
  playlists,
  likedTrackIds,
  history,
  preferences,
  artworkShape,
  spotifyConnected = false,
  onConnectSpotify,
  onPlayTrack,
  onAddToQueue,
  onToggleLike,
  onOpenPlaylist,
  onUpdatePreferences,
}: LibraryViewProps) {
  const [section, setSection] = useState<'liked' | 'albums' | 'artists' | 'recent' | 'collections'>('liked');
  const [searchText, setSearchText] = useState('');
  const [sortBy, setSortBy] = useState<'title' | 'artist' | 'duration' | 'year'>('title');
  const [selectedArtistId, setSelectedArtistId] = useState<string | null>(null);

  const likedTracks = filterAndSortTracks(
    tracks.filter((t) => likedTrackIds.has(t.id)),
    { query: searchText, sortBy },
  );

  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const recentTracks = history
    .map((h) => trackMap.get(h.trackId))
    .filter((t): t is Track => Boolean(t));

  const filteredAlbums = albums.filter(
    (a) =>
      !searchText.trim() ||
      a.title.toLowerCase().includes(searchText.toLowerCase()) ||
      a.artist.toLowerCase().includes(searchText.toLowerCase()),
  );

  const followedArtists = artists.filter(
    (a) =>
      a.followed &&
      (!searchText.trim() || a.name.toLowerCase().includes(searchText.toLowerCase())),
  );

  const customCollections = playlists.filter(
    (p) => p.source === 'custom' || p.source === 'spotify' || p.source === 'apple',
  );

  return (
    <section aria-label="Your Music Library" className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Your Library</h1>
          <p className="text-sm text-[var(--sonara-text-muted)] mt-1">
            {likedTrackIds.size} liked songs · {albums.length} saved albums · {followedArtists.length} followed artists
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center p-1 rounded-lg bg-[var(--sonara-surface)] border border-[var(--sonara-border)]">
            <button
              type="button"
              onClick={() => onUpdatePreferences({ libraryViewMode: 'grid' })}
              aria-label="Grid layout"
              className={`p-1.5 rounded-md ${
                preferences.libraryViewMode === 'grid'
                  ? 'bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text)]'
                  : 'text-[var(--sonara-text-muted)]'
              }`}
            >
              <Grid2x2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onUpdatePreferences({ libraryViewMode: 'list' })}
              aria-label="List layout"
              className={`p-1.5 rounded-md ${
                preferences.libraryViewMode === 'list'
                  ? 'bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text)]'
                  : 'text-[var(--sonara-text-muted)]'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Library Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'liked', label: `Liked Songs (${likedTrackIds.size})` },
              { id: 'albums', label: `Saved Albums (${albums.length})` },
              { id: 'artists', label: `Followed Artists (${followedArtists.length})` },
              { id: 'recent', label: 'Recently Played' },
              { id: 'collections', label: `Synced & Custom (${customCollections.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                section === item.id
                  ? 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                  : 'bg-[var(--sonara-surface)] border border-[var(--sonara-border)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 text-[var(--sonara-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Filter library..."
              aria-label="Search within library"
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-surface)] text-[var(--sonara-text)]"
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'title' | 'artist' | 'duration' | 'year')}
            aria-label="Sort library tracks"
            className="px-3 py-1.5 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-surface)] text-[var(--sonara-text)]"
          >
            <option value="title">Sort: Title</option>
            <option value="artist">Sort: Artist</option>
            <option value="year">Sort: Year</option>
            <option value="duration">Sort: Duration</option>
          </select>
        </div>
      </div>

      {/* Liked Songs */}
      {section === 'liked' && (
        likedTracks.length === 0 ? (
          <div className="p-10 text-center sonara-radius border border-dashed border-[var(--sonara-border)] text-sm text-[var(--sonara-text-muted)]">
            No liked songs match your filter. Click the heart icon on any track to save it here.
          </div>
        ) : preferences.libraryViewMode === 'grid' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {likedTracks.map((trk) => (
              <div
                key={trk.id}
                className="p-4 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] transition-colors space-y-3"
              >
                <ArtworkImage
                  src={trk.artworkUrl}
                  alt={trk.title}
                  accentHex={trk.accentHex}
                  shape={artworkShape}
                  className="w-full aspect-square"
                />
                <div>
                  <div className="text-sm font-semibold truncate">{trk.title}</div>
                  <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                    {trk.artist} · {formatDuration(trk.durationSec)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(trk)}
                    className="flex-1 py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1"
                    style={{
                      backgroundColor: 'var(--sonara-accent)',
                      color: 'var(--sonara-accent-contrast)',
                    }}
                  >
                    <Play className="w-3 h-3" fill="currentColor" />
                    <span>Play</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleLike(trk.id)}
                    aria-label={`Remove ${trk.title} from liked songs`}
                    className="p-1.5 rounded-lg border border-[var(--sonara-border)]"
                  >
                    <Heart className="w-3.5 h-3.5 text-[var(--sonara-accent)]" fill="currentColor" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] divide-y divide-[var(--sonara-border)]">
            {likedTracks.map((trk) => (
              <div key={trk.id} className="flex items-center gap-4 px-4 py-3 hover:bg-[var(--sonara-surface-elevated)]">
                <button type="button" onClick={() => onPlayTrack(trk)} aria-label={`Play ${trk.title}`}>
                  <ArtworkImage
                    src={trk.artworkUrl}
                    alt={trk.title}
                    accentHex={trk.accentHex}
                    shape={artworkShape}
                    className="w-10 h-10"
                  />
                </button>
                <button type="button" onClick={() => onPlayTrack(trk)} className="min-w-0 flex-1 text-left">
                  <div className="text-sm font-medium truncate">{trk.title}</div>
                  <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                    {trk.artist} · {trk.album}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onAddToQueue(trk)}
                  aria-label={`Add ${trk.title} to queue`}
                  className="p-2 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                >
                  <Plus className="w-4 h-4" />
                </button>
                <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)]">
                  {formatDuration(trk.durationSec)}
                </span>
              </div>
            ))}
          </div>
        )
      )}

      {/* Saved Albums */}
      {section === 'albums' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-5">
          {filteredAlbums.map((alb) => {
            const first = tracks.find((t) => alb.trackIds.includes(t.id)) || tracks[0];
            return (
              <button
                key={alb.id}
                type="button"
                onClick={() => first && onPlayTrack(first)}
                className="text-left p-4 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] transition-colors space-y-3"
              >
                <ArtworkImage
                  src={alb.artworkUrl}
                  alt={alb.title}
                  accentHex={alb.accentHex}
                  shape={artworkShape}
                  className="w-full aspect-square"
                />
                <div>
                  <div className="text-sm font-semibold truncate">{alb.title}</div>
                  <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                    {alb.artist} · {alb.year}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Followed Artists & Interactive Discography Explorer */}
      {section === 'artists' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {followedArtists.map((art) => {
              const isSelected = selectedArtistId === art.id;
              const artistTracks = tracks.filter((t) => t.artistId === art.id || t.artist === art.name);
              return (
                <div
                  key={art.id}
                  className={`p-5 sonara-radius border transition-colors flex items-center gap-4 ${
                    isSelected
                      ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)]'
                      : 'border-[var(--sonara-border)] bg-[var(--sonara-surface)]'
                  }`}
                >
                  <ArtworkImage
                    src={art.artworkUrl}
                    alt={art.name}
                    shape="circle"
                    className="w-16 h-16 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-display text-base font-semibold truncate">{art.name}</div>
                    <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                      {art.genre} · {art.monthlyListeners}
                    </div>
                    <div className="flex items-center gap-3 mt-2">
                      <button
                        type="button"
                        onClick={() => artistTracks[0] && onPlayTrack(artistTracks[0])}
                        className="text-xs font-medium text-[var(--sonara-accent)] hover:underline"
                      >
                        Play top track
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedArtistId(isSelected ? null : art.id)}
                        className="text-xs text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] underline"
                      >
                        {isSelected ? 'Hide discography' : 'Discography'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {selectedArtistId && (() => {
            const art = artists.find((a) => a.id === selectedArtistId);
            if (!art) return null;
            const artistTracks = tracks.filter((t) => t.artistId === art.id || t.artist === art.name);
            const artistAlbums = albums.filter((a) => a.artist === art.name);
            return (
              <div className="p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--sonara-border)] pb-4">
                  <div className="flex items-center gap-4">
                    <ArtworkImage
                      src={art.artworkUrl}
                      alt={art.name}
                      shape="circle"
                      className="w-14 h-14 shrink-0"
                    />
                    <div>
                      <h2 className="font-display text-xl font-semibold">{art.name} — Discography</h2>
                      <p className="text-xs text-[var(--sonara-text-muted)]">
                        {art.genre} · {artistAlbums.length} album(s) · {artistTracks.length} track(s)
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedArtistId(null)}
                    className="text-xs text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                  >
                    Close
                  </button>
                </div>

                {artistAlbums.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    {artistAlbums.map((alb) => {
                      const first = tracks.find((t) => alb.trackIds.includes(t.id)) || artistTracks[0];
                      return (
                        <button
                          key={alb.id}
                          type="button"
                          onClick={() => first && onPlayTrack(first)}
                          className="p-3 rounded-xl bg-[var(--sonara-bg)] border border-[var(--sonara-border)] hover:border-[var(--sonara-accent)] text-left space-y-2 transition-colors"
                        >
                          <ArtworkImage
                            src={alb.artworkUrl}
                            alt={alb.title}
                            accentHex={alb.accentHex}
                            shape={artworkShape}
                            className="w-full aspect-square"
                          />
                          <div className="text-xs font-semibold truncate">{alb.title}</div>
                          <div className="text-[11px] text-[var(--sonara-text-muted)]">
                            {alb.year} · {alb.genre}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="divide-y divide-[var(--sonara-border)]">
                  {artistTracks.map((trk) => (
                    <div key={trk.id} className="flex items-center gap-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => onPlayTrack(trk)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left hover:opacity-85"
                      >
                        <ArtworkImage
                          src={trk.artworkUrl}
                          alt={trk.title}
                          accentHex={trk.accentHex}
                          shape={artworkShape}
                          className="w-9 h-9 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{trk.title}</div>
                          <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                            {trk.album} · {trk.year}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddToQueue(trk)}
                        aria-label={`Add ${trk.title} to queue`}
                        className="p-1.5 rounded hover:bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text-muted)]"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                      <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)]">
                        {formatDuration(trk.durationSec)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Recently Played */}
      {section === 'recent' && (
        recentTracks.length === 0 ? (
          <div className="p-10 text-center sonara-radius border border-dashed border-[var(--sonara-border)] text-sm text-[var(--sonara-text-muted)]">
            No tracks played yet this session. Press Play on any track to record listening history.
          </div>
        ) : (
          <div className="sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] divide-y divide-[var(--sonara-border)]">
            {recentTracks.map((trk, i) => (
              <button
                key={`${trk.id}-${i}`}
                type="button"
                onClick={() => onPlayTrack(trk)}
                className="w-full flex items-center gap-4 px-4 py-3 hover:bg-[var(--sonara-surface-elevated)] text-left"
              >
                <ArtworkImage
                  src={trk.artworkUrl}
                  alt={trk.title}
                  accentHex={trk.accentHex}
                  shape={artworkShape}
                  className="w-10 h-10 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate">{trk.title}</div>
                  <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                    {trk.artist} · {trk.album}
                  </div>
                </div>
                <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)]">
                  {history[i]?.playedAt}
                </span>
              </button>
            ))}
          </div>
        )
      )}

      {/* Custom & Synced Spotify Playlists */}
      {section === 'collections' && (
        customCollections.length === 0 ? (
          <div className="p-10 text-center sonara-radius border border-dashed border-[var(--sonara-border)] text-sm text-[var(--sonara-text-muted)] space-y-3">
            <p>
              {spotifyConnected
                ? 'No Spotify or custom playlists found yet. Create one in Playlists or import a Spotify link.'
                : 'Connect your Spotify account to sync all your Spotify playlists, or create custom collections.'}
            </p>
            {!spotifyConnected && onConnectSpotify && (
              <button
                type="button"
                onClick={onConnectSpotify}
                className="px-4 py-2 rounded-lg text-xs font-semibold"
                style={{ backgroundColor: '#1DB954', color: '#07140B' }}
              >
                Connect Spotify Playlists
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {customCollections.map((pl) => (
              <button
                key={pl.id}
                type="button"
                role="menuitem"
                aria-label={`${pl.name} by ${pl.curator}`}
                tabIndex={0}
                onClick={() => onOpenPlaylist(pl.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenPlaylist(pl.id);
                  }
                }}
                className="p-4 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] text-left flex items-center gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <ArtworkImage
                  src={pl.artworkUrl}
                  alt={pl.name}
                  accentHex={pl.accentHex}
                  shape={artworkShape}
                  className="w-16 h-16 shrink-0"
                />
                <div className="min-w-0">
                  <div className="font-display text-base font-semibold truncate">{pl.name}</div>
                  <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                    {pl.source === 'spotify'
                      ? `Spotify · ${pl.curator}`
                      : pl.source === 'apple'
                        ? 'Apple Music'
                        : pl.curator}{' '}
                    · {pl.totalTracks ?? pl.trackIds.length} tracks
                  </div>
                </div>
              </button>
            ))}
          </div>
        )
      )}
    </section>
  );
}
