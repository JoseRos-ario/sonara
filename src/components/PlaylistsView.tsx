import { useEffect, useState } from 'react';
import {
  ChevronDown,
  Heart,
  Link2,
  ListPlus,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Shuffle,
  Trash2,
} from 'lucide-react';
import type {
  AppleMusicAuthStatus,
  ArtworkShape,
  Playlist,
  SpotifyAuthStatus,
  Track,
} from '../types/music';
import { formatDuration } from '../utils/musicLogic';
import { ArtworkImage } from './ArtworkImage';

interface PlaylistsViewProps {
  playlists: Playlist[];
  tracks: Track[];
  likedTrackIds: Set<string>;
  selectedPlaylistId: string | null;
  artworkShape: ArtworkShape;
  spotifyStatus: SpotifyAuthStatus;
  appleStatus: AppleMusicAuthStatus;
  loadingPlaylistId: string | null;
  playlistLoadError: string | null;
  refreshingSpotify: boolean;
  onSelectPlaylist: (id: string) => void;
  onLoadSpotifyPlaylistTracks: (playlistId: string, offset?: number) => void;
  onLoadApplePlaylistTracks: (playlistId: string) => void;
  onImportSpotifyPlaylist: (urlOrId: string) => Promise<{ ok: boolean; error?: string }>;
  onRefreshSpotify: () => void;
  onRefreshApple: () => void;
  onConnectSpotify: () => void;
  onPlayTrack: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onToggleLike: (trackId: string, track?: Track) => void;
  onQueuePlaylist: (trackList: Track[], shuffle?: boolean) => void;
  onCreatePlaylist: (name: string, description: string) => void;
  onRemoveTrackFromPlaylist?: (playlistId: string, trackId: string) => void;
  onOpenContextMenu?: (e: React.MouseEvent, track: Track) => void;
}

export function PlaylistsView({
  playlists,
  tracks,
  likedTrackIds,
  selectedPlaylistId,
  artworkShape,
  spotifyStatus,
  appleStatus,
  loadingPlaylistId,
  playlistLoadError,
  refreshingSpotify,
  onSelectPlaylist,
  onLoadSpotifyPlaylistTracks,
  onLoadApplePlaylistTracks,
  onImportSpotifyPlaylist,
  onRefreshSpotify,
  onRefreshApple,
  onConnectSpotify,
  onPlayTrack,
  onAddToQueue,
  onToggleLike,
  onQueuePlaylist,
  onCreatePlaylist,
  onRemoveTrackFromPlaylist,
  onOpenContextMenu,
}: PlaylistsViewProps) {
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [filterSource, setFilterSource] = useState<'all' | 'spotify' | 'apple' | 'custom' | 'sonara'>('all');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [importInput, setImportInput] = useState('');
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const spotifyPlaylists = playlists.filter((p) => p.source === 'spotify');
  const applePlaylists = playlists.filter((p) => p.source === 'apple');
  const visiblePlaylists =
    filterSource === 'all' ? playlists : playlists.filter((p) => p.source === filterSource);

  const activePlaylist =
    playlists.find((p) => p.id === selectedPlaylistId) || visiblePlaylists[0] || playlists[0] || null;

  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const activeTracks = activePlaylist
    ? activePlaylist.trackIds
        .map((id) => trackMap.get(id))
        .filter((t): t is Track => Boolean(t))
    : [];

  // Auto-load Spotify or Apple Music playlist tracks whenever selected and empty
  useEffect(() => {
    if (!activePlaylist || activePlaylist.trackIds.length > 0 || loadingPlaylistId === activePlaylist.id) {
      return;
    }
    if (activePlaylist.source === 'spotify') {
      onLoadSpotifyPlaylistTracks(activePlaylist.id, 0);
    } else if (activePlaylist.source === 'apple') {
      onLoadApplePlaylistTracks(activePlaylist.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePlaylist?.id]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onCreatePlaylist(name.trim(), description.trim() || 'Custom SONARA collection');
    setName('');
    setDescription('');
    setCreating(false);
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importInput.trim()) return;
    setImportLoading(true);
    setImportError(null);
    const res = await onImportSpotifyPlaylist(importInput.trim());
    setImportLoading(false);
    if (res.ok) {
      setImportInput('');
      setImporting(false);
    } else {
      setImportError(res.error || 'Could not import Spotify playlist.');
    }
  };

  const isLoadingActive = Boolean(activePlaylist && loadingPlaylistId === activePlaylist.id);
  const hasMorePlaylistTracks = Boolean(
    activePlaylist &&
      activePlaylist.source === 'spotify' &&
      activePlaylist.totalTracks &&
      activeTracks.length > 0 &&
      activeTracks.length < activePlaylist.totalTracks,
  );

  return (
    <section aria-label="Playlists" className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Playlists</h1>
          <p className="text-sm text-[var(--sonara-text-muted)] mt-1">
            Your Spotify and Apple Music playlists, imported mixes, curated collections, and custom playlists.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {spotifyStatus.connected && (
            <button
              type="button"
              onClick={onRefreshSpotify}
              disabled={refreshingSpotify}
              className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingSpotify ? 'animate-spin' : ''}`} />
              <span>Sync Spotify</span>
            </button>
          )}

          {appleStatus.connected && (
            <button
              type="button"
              onClick={onRefreshApple}
              className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#FA243C]" />
              <span>Sync Apple Music</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setImporting((v) => !v);
              setCreating(false);
              setImportError(null);
            }}
            className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] flex items-center gap-1.5 whitespace-nowrap"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Import Spotify Link</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCreating((v) => !v);
              setImporting(false);
            }}
            className="px-4 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
            style={{
              backgroundColor: 'var(--sonara-accent)',
              color: 'var(--sonara-accent-contrast)',
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Playlist</span>
          </button>
        </div>
      </div>

      {/* Sync Banner (when neither Spotify nor Apple Music account is connected yet) */}
      {!spotifyStatus.connected && !appleStatus.connected && (
        <div className="p-4 sm:p-5 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold">
              Load your Spotify or Apple Music playlists
            </h2>
            <p className="text-xs text-[var(--sonara-text-muted)] max-w-2xl">
              Connect Spotify or Apple Music to sync your personal playlists automatically—or use{' '}
              <strong className="text-[var(--sonara-text)]">Import Spotify Link</strong> above to
              open any public Spotify playlist right away.
            </p>
          </div>
          <button
            type="button"
            onClick={onConnectSpotify}
            className="px-4 py-2.5 rounded-lg text-xs font-semibold shrink-0 whitespace-nowrap"
            style={{
              backgroundColor: 'var(--sonara-accent)',
              color: 'var(--sonara-accent-contrast)',
            }}
          >
            Connect Music Services
          </button>
        </div>
      )}

      {playlistLoadError && (
        <div
          role="alert"
          className="p-4 sonara-radius border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3"
        >
          <span>{playlistLoadError}</span>
          <button
            type="button"
            onClick={onConnectSpotify}
            className="px-3 py-1.5 rounded-lg font-medium border border-amber-400/40 hover:bg-amber-500/20 text-amber-100 whitespace-nowrap"
          >
            Reconnect Spotify
          </button>
        </div>
      )}

      {/* Import Spotify Playlist by URL or ID */}
      {importing && (
        <form
          onSubmit={handleImport}
          className="p-5 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-3"
        >
          <div className="text-xs font-medium">
            Import a Spotify Playlist by URL or Playlist ID
          </div>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <input
              type="text"
              value={importInput}
              onChange={(e) => setImportInput(e.target.value)}
              placeholder="https://open.spotify.com/playlist/... or spotify:playlist:..."
              aria-label="Spotify playlist URL or ID"
              required
              className="md:col-span-10 px-3.5 py-2 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
            />
            <button
              type="submit"
              disabled={importLoading}
              className="md:col-span-2 py-2 px-4 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              style={{
                backgroundColor: 'var(--sonara-accent)',
                color: 'var(--sonara-accent-contrast)',
              }}
            >
              {importLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading</span>
                </>
              ) : (
                <span>Import</span>
              )}
            </button>
          </div>
          {importError && <p className="text-xs text-amber-300">{importError}</p>}
        </form>
      )}

      {/* Create Custom Playlist Form */}
      {creating && (
        <form
          onSubmit={handleCreate}
          className="p-5 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] grid grid-cols-1 md:grid-cols-12 gap-3"
        >
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Playlist title..."
            maxLength={80}
            aria-label="New playlist title"
            required
            className="md:col-span-4 px-3.5 py-2 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short description..."
            maxLength={240}
            aria-label="New playlist description"
            className="md:col-span-6 px-3.5 py-2 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
          />
          <button
            type="submit"
            className="md:col-span-2 py-2 px-4 rounded-lg text-xs font-medium"
            style={{
              backgroundColor: 'var(--sonara-accent)',
              color: 'var(--sonara-accent-contrast)',
            }}
          >
            Create
          </button>
        </form>
      )}

      {/* Source Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'all', label: `All Playlists (${playlists.length})` },
            { id: 'spotify', label: `Spotify (${spotifyPlaylists.length})` },
            { id: 'apple', label: `Apple Music (${applePlaylists.length})` },
            {
              id: 'custom',
              label: `Custom (${playlists.filter((p) => p.source === 'custom').length})`,
            },
            {
              id: 'sonara',
              label: `Curated (${playlists.filter((p) => p.source === 'sonara').length})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilterSource(tab.id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              filterSource === tab.id
                ? tab.id === 'apple'
                  ? 'bg-[#FA243C] text-white'
                  : 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                : 'bg-[var(--sonara-surface)] border border-[var(--sonara-border)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Playlist Selector Grid */}
      {visiblePlaylists.length === 0 ? (
        <div className="p-8 text-center sonara-radius border border-dashed border-[var(--sonara-border)] text-sm text-[var(--sonara-text-muted)] space-y-3">
          <p>
            {filterSource === 'apple'
              ? 'No Apple Music playlists loaded yet. Connect your Apple Music account via MusicKit to sync your personal library.'
              : filterSource === 'spotify'
                ? 'No Spotify playlists loaded yet. Connect your Spotify account or import any Spotify playlist link.'
                : 'No playlists in this category yet.'}
          </p>
          {((filterSource === 'spotify' && !spotifyStatus.connected) ||
            (filterSource === 'apple' && !appleStatus.connected)) && (
            <button
              type="button"
              onClick={onConnectSpotify}
              className="px-4 py-2 rounded-lg text-xs font-semibold"
              style={
                filterSource === 'apple'
                  ? { backgroundColor: '#FA243C', color: '#FFFFFF' }
                  : { backgroundColor: '#1DB954', color: '#07140B' }
              }
            >
              {filterSource === 'apple' ? 'Connect Apple Music' : 'Connect Spotify'}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {visiblePlaylists.map((pl) => {
            const selected = activePlaylist?.id === pl.id;
            const displayCount = pl.totalTracks ?? pl.trackIds.length;
            return (
              <button
                key={pl.id}
                type="button"
                role="menuitem"
                aria-label={`${pl.name} by ${pl.curator}`}
                tabIndex={0}
                onClick={() => onSelectPlaylist(pl.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPlaylist(pl.id);
                  }
                }}
                className={`p-3.5 sonara-radius border text-left transition-colors flex items-center gap-3.5 ${
                  selected
                    ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)]'
                    : 'border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)]'
                } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500`}
              >
                <div className="flex flex-col gap-1 min-w-0">
                  <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                    {pl.curator}
                  </div>
                  <div className="font-medium text-sm truncate">{pl.name}</div>
                  <div className="text-xs text-[var(--sonara-text-muted)]">
                    {displayCount} tracks · {pl.source === 'custom' ? 'Custom' : pl.source === 'sonara' ? 'Curated' : 'Imported'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Selected Playlist Detail */}
      {activePlaylist && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <ArtworkImage
                src={activePlaylist.artworkUrl}
                alt={activePlaylist.name}
                accentHex={activePlaylist.accentHex}
                shape={artworkShape}
                className="w-24 h-24 shrink-0 border border-[var(--sonara-border)]"
              />
              <div className="min-w-0">
                <div className="text-xs text-[var(--sonara-text-muted)]">
                  {activePlaylist.source === 'spotify' ? 'Spotify Playlist · ' : ''}
                  {activePlaylist.curator} ·{' '}
                  {activePlaylist.totalTracks ?? activeTracks.length} tracks
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold mt-1 truncate">
                  {activePlaylist.name}
                </h2>
                <p className="text-sm text-[var(--sonara-text-muted)] mt-1 max-w-xl">
                  {activePlaylist.description}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={activeTracks.length === 0}
                onClick={() => activeTracks[0] && onPlayTrack(activeTracks[0])}
                className="px-5 py-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-2 disabled:opacity-40 whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--sonara-accent)',
                  color: 'var(--sonara-accent-contrast)',
                }}
              >
                <Play className="w-3.5 h-3.5" fill="currentColor" />
                <span>Play All</span>
              </button>

              <button
                type="button"
                disabled={activeTracks.length === 0}
                onClick={() => onQueuePlaylist(activeTracks, true)}
                className="px-4 py-2.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Queue Shuffle</span>
              </button>

              <button
                type="button"
                disabled={activeTracks.length === 0}
                onClick={() => onQueuePlaylist(activeTracks, false)}
                className="px-4 py-2.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <ListPlus className="w-3.5 h-3.5" />
                <span>Queue All</span>
              </button>
            </div>
          </div>

          {isLoadingActive && activeTracks.length === 0 ? (
            <div className="p-10 flex items-center justify-center gap-2.5 text-sm text-[var(--sonara-text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading tracks from Spotify...</span>
            </div>
          ) : playlistLoadError && activeTracks.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-amber-200">{playlistLoadError}</p>
              {!spotifyStatus.connected && (
                <button
                  type="button"
                  onClick={onConnectSpotify}
                  className="px-4 py-2 rounded-lg text-xs font-semibold"
                  style={{ backgroundColor: '#1DB954', color: '#07140B' }}
                >
                  Connect Spotify Account
                </button>
              )}
            </div>
          ) : activeTracks.length === 0 ? (
            <div className="p-10 text-center text-sm text-[var(--sonara-text-muted)]">
              This playlist currently has no tracks. Use any track’s context menu or Save Queue to
              populate collections.
            </div>
          ) : (
            <>
              <div className="divide-y divide-[var(--sonara-border)]">
                {activeTracks.map((trk, idx) => {
                  const liked = likedTrackIds.has(trk.id);
                  return (
                    <div
                      key={`${trk.id}-${idx}`}
                      onContextMenu={(e) => onOpenContextMenu?.(e, trk)}
                      className="flex items-center gap-4 px-6 py-3 hover:bg-[var(--sonara-surface-elevated)] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onPlayTrack(trk)}
                        className="flex items-center gap-4 min-w-0 flex-1 text-left"
                      >
                        <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)] w-5">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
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
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleLike(trk.id, trk)}
                        aria-label={liked ? `Unlike ${trk.title}` : `Like ${trk.title}`}
                        className="p-1.5 rounded text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                      >
                        <Heart
                          className="w-3.5 h-3.5"
                          style={liked ? { color: 'var(--sonara-accent)' } : undefined}
                          fill={liked ? 'currentColor' : 'none'}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddToQueue(trk)}
                        aria-label={`Add ${trk.title} to queue`}
                        className="p-1.5 rounded text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      {activePlaylist.source === 'custom' && onRemoveTrackFromPlaylist && (
                        <button
                          type="button"
                          onClick={() => onRemoveTrackFromPlaylist(activePlaylist.id, trk.id)}
                          aria-label={`Remove ${trk.title} from ${activePlaylist.name}`}
                          className="p-1.5 rounded text-[var(--sonara-text-muted)] hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)] w-10 text-right">
                        {formatDuration(trk.durationSec)}
                      </span>
                    </div>
                  );
                })}
              </div>

              {hasMorePlaylistTracks && (
                <div className="p-4 border-t border-[var(--sonara-border)] flex justify-center">
                  <button
                    type="button"
                    disabled={isLoadingActive}
                    onClick={() =>
                      onLoadSpotifyPlaylistTracks(activePlaylist.id, activeTracks.length)
                    }
                    className="px-4 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-bg)] hover:bg-[var(--sonara-surface-elevated)] inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    {isLoadingActive ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Loading more tracks...</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5" />
                        <span>
                          Load More ({activeTracks.length} of {activePlaylist.totalTracks})
                        </span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}