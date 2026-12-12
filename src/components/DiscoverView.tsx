import { useMemo, useState } from 'react';
import { Flame, Loader2, Play, Plus, Shuffle, Sparkles } from 'lucide-react';
import type { Artist, ArtworkShape, Track } from '../types/music';
import { filterAndSortTracks, formatDuration } from '../utils/musicLogic';
import { searchSpotifyCatalog } from '../lib/spotifyClient';
import { searchAppleMusicCatalog } from '../lib/appleMusicClient';
import { ArtworkImage } from './ArtworkImage';

interface DiscoverViewProps {
  tracks: Track[];
  artists: Artist[];
  currentTrack: Track;
  artworkShape: ArtworkShape;
  onPlayTrack: (track: Track) => void;
  onOpenArtist: (artist: Artist) => void;
  onAddToQueue: (track: Track) => void;
  onRandomDiscovery: () => void;
}
const MOODS = ['All', 'Late Night', 'Focus', 'Euphoric', 'Melancholic', 'Energetic', 'Ambient'];
const DECADES = ['All', '2020s', '2010s', '2000s', '1990s'];

export function DiscoverView({
  tracks,
  artists,
  currentTrack,
  artworkShape,
  onPlayTrack,
  onOpenArtist,
  onAddToQueue,
  onRandomDiscovery,
}: DiscoverViewProps) {
  const [mood, setMood] = useState('All');
  const [decade, setDecade] = useState('All');
  const [genre, setGenre] = useState('All');
  const [loadingArtistId, setLoadingArtistId] = useState<string | null>(null);

  const handlePlayArtist = async (art: Artist) => {
    const artistLower = art.name.toLowerCase();
    const localMatch = tracks.find(
      (t) =>
        t.artistId === art.id ||
        t.artist.toLowerCase() === artistLower ||
        t.artist.toLowerCase().includes(artistLower),
    );
    if (localMatch) {
      onPlayTrack(localMatch);
      return;
    }

    if (loadingArtistId === art.id) return;
    setLoadingArtistId(art.id);
    try {
      const spRes = await searchSpotifyCatalog(`artist:"${art.name}"`, {
        limit: 5,
        types: 'track',
      });
      const exactSp =
        spRes.tracks.find((t) => t.artist.toLowerCase().includes(artistLower)) ||
        spRes.tracks[0];
      if (exactSp) {
        onPlayTrack(exactSp);
        return;
      }

      const amRes = await searchAppleMusicCatalog(art.name, { limit: 5 });
      const exactAm =
        amRes.tracks.find((t) => t.artist.toLowerCase().includes(artistLower)) ||
        amRes.tracks[0];
      if (exactAm) {
        onPlayTrack(exactAm);
      }
    } finally {
      setLoadingArtistId((curr) => (curr === art.id ? null : curr));
    }
  };

  const genres = ['All', ...Array.from(new Set(tracks.map((t) => t.genre)))];
  const filtered = filterAndSortTracks(tracks, { mood, decade, genre });
  const hiddenGems = tracks.filter((t) => t.isHiddenGem);
  const newReleases = tracks.filter((t) => t.isNewRelease);

  const similarSongs = useMemo(() => {
    return tracks
      .filter(
        (t) =>
          t.id !== currentTrack.id &&
          (t.genre === currentTrack.genre ||
            t.mood === currentTrack.mood ||
            Math.abs(t.bpm - currentTrack.bpm) <= 18),
      )
      .slice(0, 4);
  }, [tracks, currentTrack]);

  const similarArtists = useMemo(() => {
    const others = artists.filter((a) => a.id !== currentTrack.artistId);
    const sameGenre = others.filter((a) => a.genre === currentTrack.genre);
    return [...sameGenre, ...others.filter((a) => a.genre !== currentTrack.genre)].slice(0, 4);
  }, [artists, currentTrack]);

  const trendingTracks = useMemo(() => {
    return [...tracks].sort((a, b) => b.bpm - a.bpm).slice(0, 4);
  }, [tracks]);

  return (
    <section aria-label="Music Discovery" className="space-y-9">
      {/* Header + Random Discovery CTA */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Discover</h1>
          <p className="text-sm text-[var(--sonara-text-muted)] mt-1">
            Discover Weekly, similar artists, trending cuts, moods, decades, and hidden gems.
          </p>
        </div>

        <button
          type="button"
          onClick={onRandomDiscovery}
          className="px-4 py-2.5 rounded-lg text-xs font-medium flex items-center gap-2 whitespace-nowrap"
          style={{
            backgroundColor: 'var(--sonara-accent)',
            color: 'var(--sonara-accent-contrast)',
          }}
        >
          <Shuffle className="w-3.5 h-3.5" />
          <span>Random Discovery</span>
        </button>
      </div>

      {/* Discover Weekly & Daily Mix Spotlight */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div
          className="lg:col-span-7 p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] relative overflow-hidden flex flex-col justify-between gap-5"
          style={{
            background: `linear-gradient(145deg, var(--sonara-surface), ${currentTrack.accentHex}24)`,
          }}
        >
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--sonara-accent)]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Discover Weekly · Updated for Your Listening Habits</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              Because you listened to {currentTrack.title}
            </h2>
            <p className="text-xs sm:text-sm text-[var(--sonara-text-muted)] max-w-xl leading-relaxed">
              Curated around {currentTrack.genre}, {currentTrack.mood.toLowerCase()} acoustics, and {currentTrack.bpm} BPM studio pacing.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {similarSongs.map((trk) => (
              <button
                key={trk.id}
                type="button"
                onClick={() => onPlayTrack(trk)}
                className="p-2.5 rounded-xl bg-[var(--sonara-bg)]/80 border border-[var(--sonara-border)] hover:border-[var(--sonara-accent)] transition-colors flex items-center gap-3 text-left"
              >
                <ArtworkImage
                  src={trk.artworkUrl}
                  alt={trk.title}
                  accentHex={trk.accentHex}
                  shape={artworkShape}
                  className="w-11 h-11 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold truncate">{trk.title}</div>
                  <div className="text-[11px] text-[var(--sonara-text-muted)] truncate">
                    {trk.artist} · {trk.mood}
                  </div>
                </div>
                <Play className="w-3.5 h-3.5 text-[var(--sonara-accent)] shrink-0" fill="currentColor" />
              </button>
            ))}
          </div>
        </div>

        {/* Trending Now */}
        <div className="lg:col-span-5 p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold flex items-center gap-2">
              <Flame className="w-4 h-4 text-[var(--sonara-accent)]" />
              <span>Trending & Daily Picks</span>
            </h2>
            <span className="font-mono-tabular text-[11px] text-[var(--sonara-text-muted)]">
              Today
            </span>
          </div>
          <div className="divide-y divide-[var(--sonara-border)]">
            {trendingTracks.map((trk, idx) => (
              <button
                key={trk.id}
                type="button"
                onClick={() => onPlayTrack(trk)}
                className="w-full flex items-center gap-3 py-2.5 text-left hover:opacity-85 transition-opacity"
              >
                <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)] w-4">
                  {idx + 1}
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
                    {trk.artist} · {trk.genre}
                  </div>
                </div>
                <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)]">
                  {formatDuration(trk.durationSec)}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Similar Artists Strip */}
      <div className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Similar Artists to Explore</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {similarArtists.map((art) => (
            <button
              key={art.id}
              type="button"
              onClick={() => onOpenArtist(art)}
              className="p-4 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] transition-colors flex items-center gap-3.5 text-left"
            >
              <ArtworkImage
                src={art.artworkUrl}
                alt={art.name}
                shape="circle"
                className="w-14 h-14 shrink-0 border border-[var(--sonara-border)]"
              />
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-semibold truncate">{art.name}</div>
                <div className="text-xs text-[var(--sonara-text-muted)] truncate">{art.genre}</div>
                <div className="font-mono-tabular text-[11px] text-[var(--sonara-text-muted)] mt-0.5">
                  {art.monthlyListeners}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Mood / Decade / Genre Filters */}
      <div className="p-5 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-4">
        <div className="space-y-2">
          <div className="text-xs font-medium text-[var(--sonara-text-muted)]">Mood</div>
          <div className="flex flex-wrap gap-1.5">
            {MOODS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMood(m)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  mood === m
                    ? 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                    : 'bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[var(--sonara-border)]">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sonara-text-muted)]">Decade</div>
            <div className="flex flex-wrap gap-1.5">
              {DECADES.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDecade(d)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium font-mono-tabular transition-colors ${
                    decade === d
                      ? 'bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text)] border border-[var(--sonara-accent)]'
                      : 'bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sonara-text-muted)]">Genre</div>
            <div className="flex flex-wrap gap-1.5">
              {genres.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGenre(g)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    genre === g
                      ? 'bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text)] border border-[var(--sonara-accent)]'
                      : 'bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Filtered Discovery Cards */}
      <div className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-xl font-semibold">
            Personalized Recommendations ({filtered.length})
          </h2>
          {(mood !== 'All' || decade !== 'All' || genre !== 'All') && (
            <button
              type="button"
              onClick={() => {
                setMood('All');
                setDecade('All');
                setGenre('All');
              }}
              className="text-xs text-[var(--sonara-accent)] hover:underline"
            >
              Reset filters
            </button>
          )}
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center sonara-radius border border-dashed border-[var(--sonara-border)] text-sm text-[var(--sonara-text-muted)]">
            No tracks match that combination of mood, decade, and genre.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {filtered.map((trk) => (
              <div
                key={trk.id}
                className="group p-4 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] transition-colors flex flex-col justify-between gap-3.5"
              >
                <div className="space-y-3">
                  <div className="relative aspect-square overflow-hidden">
                    <ArtworkImage
                      src={trk.artworkUrl}
                      alt={trk.title}
                      accentHex={trk.accentHex}
                      shape={artworkShape}
                      className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  </div>
                  <div>
                    <div className="font-display text-base font-semibold truncate">{trk.title}</div>
                    <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                      {trk.artist} · {trk.year}
                    </div>
                    <div className="text-[11px] text-[var(--sonara-text-muted)] mt-1">
                      {trk.mood} · {trk.genre} · {formatDuration(trk.durationSec)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-[var(--sonara-border)]">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(trk)}
                    className="flex-1 py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5"
                    style={{
                      backgroundColor: 'var(--sonara-accent)',
                      color: 'var(--sonara-accent-contrast)',
                    }}
                  >
                    <Play className="w-3.5 h-3.5" fill="currentColor" />
                    <span>Play</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddToQueue(trk)}
                    aria-label={`Add ${trk.title} to queue`}
                    className="p-2 rounded-lg border border-[var(--sonara-border)] hover:bg-[var(--sonara-bg)]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* New Releases & Hidden Gems Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-4">
          <h2 className="font-display text-lg font-semibold">New Releases</h2>
          <div className="divide-y divide-[var(--sonara-border)]">
            {newReleases.map((trk) => (
              <button
                key={trk.id}
                type="button"
                onClick={() => onPlayTrack(trk)}
                className="w-full flex items-center gap-3 py-3 text-left hover:opacity-85 transition-opacity"
              >
                <ArtworkImage
                  src={trk.artworkUrl}
                  alt={trk.title}
                  accentHex={trk.accentHex}
                  shape={artworkShape}
                  className="w-11 h-11 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate">{trk.title}</div>
                  <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                    {trk.artist} · {trk.album} · {trk.year}
                  </div>
                </div>
                <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)]">
                  {formatDuration(trk.durationSec)}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-4">
          <h2 className="font-display text-lg font-semibold">Hidden Gems</h2>
          <div className="divide-y divide-[var(--sonara-border)]">
            {hiddenGems.map((trk) => (
              <button
                key={trk.id}
                type="button"
                onClick={() => onPlayTrack(trk)}
                className="w-full flex items-center gap-3 py-3 text-left hover:opacity-85 transition-opacity"
              >
                <ArtworkImage
                  src={trk.artworkUrl}
                  alt={trk.title}
                  accentHex={trk.accentHex}
                  shape={artworkShape}
                  className="w-11 h-11 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate">{trk.title}</div>
                  <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                    {trk.artist} · {trk.decade} · {trk.genre}
                  </div>
                </div>
                <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)]">
                  {trk.bpm} BPM
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
