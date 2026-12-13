import { useEffect, useMemo, useState } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Flame,
  Heart,
  Loader2,
  MicVocal,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Radio,
  Shuffle,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type {
  ArtworkShape,
  HistoryEntry,
  LyricLine,
  PlayerLayoutMode,
  Playlist,
  Track,
  UserPreferences,
} from '../types/music';
import {
  buildSpecializedGenrePlaylists,
  buildTopSongsByGenre,
  computeGenreAffinities,
  computeReactiveAudioFrame,
  formatDuration,
  getContrastTextForHex,
  resolveTrackGenre,
  selectSongsOfThePeriod,
  type SpecializedGenrePlaylist,
} from '../utils/musicLogic';
import { searchSpotifyCatalog } from '../lib/spotifyClient';
import { ArtworkImage } from './ArtworkImage';

interface HomeViewProps {
  greetingName: string;
  currentTrack: Track;
  isPlaying: boolean;
  currentTimeSec: number;
  tracks: Track[];
  playlists: Playlist[];
  history: HistoryEntry[];
  favoriteGenres: string[];
  likedTrackIds: Set<string>;
  preferences: UserPreferences;
  artworkShape: ArtworkShape;
  activeLyricLine?: LyricLine | null;
  spotifyConfigured?: boolean;
  onPlayTrack: (track: Track) => void;
  onPlayTrackList: (tracks: Track[]) => void;
  onSaveGenrePlaylist: (mix: SpecializedGenrePlaylist) => void;
  onOpenGenrePlaylist: (mix: SpecializedGenrePlaylist) => void;
  onRegisterTracks: (incoming: Track[]) => void;
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onChangeLayout: (mode: PlayerLayoutMode) => void;
  onAddToQueue: (track: Track) => void;
  onToggleLike: (trackId: string) => void;
  onOpenPlaylist: (playlistId: string) => void;
  onOpenLyrics: () => void;
  onExpandPlayer: () => void;
  onRandomDiscovery: () => void;
  onOpenContextMenu: (e: React.MouseEvent, track: Track) => void;
}

const HOME_PLAYER_MODES: { id: PlayerLayoutMode; label: string }[] = [
  { id: 'large', label: 'Large Art' },
  { id: 'vinyl', label: 'Vinyl' },
  { id: 'waveform', label: 'Waveform' },
  { id: 'minimalist', label: 'Minimalist' },
  { id: 'neon', label: 'Neon' },
  { id: 'text', label: 'Text' },
];

const EXTRA_SPOTIFY_GENRES = ['Hip-Hop', 'R&B', 'Pop', 'Indie', 'Rock'];

export function HomeView({
  greetingName,
  currentTrack,
  isPlaying,
  currentTimeSec,
  tracks,
  playlists,
  history,
  favoriteGenres,
  likedTrackIds,
  preferences,
  artworkShape,
  activeLyricLine,
  spotifyConfigured = false,
  onPlayTrack,
  onPlayTrackList,
  onSaveGenrePlaylist,
  onOpenGenrePlaylist,
  onRegisterTracks,
  onTogglePlay,
  onSeek,
  onChangeLayout,
  onAddToQueue,
  onToggleLike,
  onOpenPlaylist,
  onOpenLyrics,
  onExpandPlayer,
  onRandomDiscovery,
  onOpenContextMenu,
}: HomeViewProps) {
  const [chartPeriod, setChartPeriod] = useState<'week' | 'month'>('week');
  const [selectedGenre, setSelectedGenre] = useState<string>('');
  const [savedMixIds, setSavedMixIds] = useState<Set<string>>(() => new Set());
  const [genreLoading, setGenreLoading] = useState<string | null>(null);
  const [spotifyGenreTracks, setSpotifyGenreTracks] = useState<Record<string, Track[]>>({});
  const [liveChartEntries, setLiveChartEntries] = useState<
    ReturnType<typeof selectSongsOfThePeriod>
  >([]);

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const spacingClass = preferences.density === 'compact' ? 'space-y-7' : 'space-y-10';
  const layoutMode = preferences.playerLayout;
  const progressRatio =
    currentTrack.durationSec > 0 ? Math.min(1, currentTimeSec / currentTrack.durationSec) : 0;

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/charts/weekly?period=${chartPeriod}`)
      .then((r) => (r.ok ? r.json() : { entries: [] }))
      .then((data) => {
        if (cancelled) return;
        const entries = Array.isArray(data.entries) ? data.entries : [];
        if (entries.length > 0) {
          onRegisterTracks(entries.map((e: { track: Track }) => e.track));
          setLiveChartEntries(entries);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [chartPeriod, onRegisterTracks]);

  // Real-time genre affinity tracking from listening history, likes & Spotify playlists
  const genreAffinities = useMemo(
    () => computeGenreAffinities(tracks, history, likedTrackIds, favoriteGenres, playlists),
    [tracks, history, likedTrackIds, favoriteGenres, playlists],
  );

  // Specialized playlists generated dynamically for the user's top tracked genres
  const specializedMixes = useMemo(
    () => buildSpecializedGenrePlaylists(tracks, genreAffinities, likedTrackIds, 4, playlists),
    [tracks, genreAffinities, likedTrackIds, playlists],
  );

  // Songs of the Week / Songs of the Month (prefers live Spotify + YouTube Music chart feed)
  const fallbackPeriodChart = useMemo(
    () =>
      selectSongsOfThePeriod(
        tracks,
        history,
        likedTrackIds,
        genreAffinities,
        chartPeriod,
        5,
        playlists,
      ),
    [tracks, history, likedTrackIds, genreAffinities, chartPeriod, playlists],
  );
  const periodChart = liveChartEntries.length > 0 ? liveChartEntries : fallbackPeriodChart;

  // Available genres ordered by user's live tracked genres first, excluding 'Spotify Mix'
  const availableGenres = useMemo(() => {
    const ordered: string[] = [];
    const seen = new Set<string>();
    const add = (g: string) => {
      const clean = g.trim();
      const lower = clean.toLowerCase();
      if (!clean || lower === 'spotify mix' || lower === 'spotify library' || seen.has(lower)) {
        return;
      }
      seen.add(lower);
      ordered.push(clean);
    };
    genreAffinities.forEach((a) => add(a.genre));
    tracks.forEach((t) => add(resolveTrackGenre(t, playlists)));
    EXTRA_SPOTIFY_GENRES.forEach(add);
    return ordered;
  }, [genreAffinities, tracks, playlists]);

  const activeGenre =
    selectedGenre && availableGenres.some((g) => g.toLowerCase() === selectedGenre.toLowerCase())
      ? selectedGenre
      : availableGenres[0] || 'Electronic';

  const activeGenreAffinity = useMemo(
    () => genreAffinities.find((a) => a.genre.toLowerCase() === activeGenre.toLowerCase()) ?? null,
    [genreAffinities, activeGenre],
  );

  // Merge any live-fetched Spotify tracks for this genre with local tracks
  const mergedTracksForGenre = useMemo(() => {
    const extra = spotifyGenreTracks[activeGenre] || [];
    if (extra.length === 0) return tracks;
    const seen = new Set(tracks.map((t) => t.id));
    return [...tracks, ...extra.filter((t) => !seen.has(t.id))];
  }, [tracks, spotifyGenreTracks, activeGenre]);

  const topSongsInGenre = useMemo(
    () =>
      buildTopSongsByGenre(mergedTracksForGenre, activeGenre, [], likedTrackIds, 6, playlists),
    [mergedTracksForGenre, activeGenre, likedTrackIds, playlists],
  );

  // Fetch live Spotify cuts for any genre chart
  const handleLoadLiveGenreCuts = async (genre: string) => {
    if (!spotifyConfigured || genreLoading === genre) return;
    setGenreLoading(genre);
    try {
      const res = await searchSpotifyCatalog(`genre:${genre} ${genre}`, {
        limit: 8,
        types: 'track',
      });
      if (res.tracks.length > 0) {
        const tagged = res.tracks.map((t) => ({ ...t, genre }));
        setSpotifyGenreTracks((prev) => ({ ...prev, [genre]: tagged }));
        onRegisterTracks(tagged);
      }
    } finally {
      setGenreLoading(null);
    }
  };

  const attemptedGenresRef = useMemo(() => new Set<string>(), []);

  useEffect(() => {
    if (!spotifyConfigured) return;

    const targets = new Set<string>([
      activeGenre,
      ...genreAffinities.slice(0, 4).map((g) => g.genre),
    ]);

    for (const genre of targets) {
      if (!genre || genre.toLowerCase() === 'spotify mix') continue;
      const key = genre.toLowerCase();
      if (attemptedGenresRef.has(key) || spotifyGenreTracks[genre]) continue;

      const existingCount = tracks.filter(
        (t) => resolveTrackGenre(t, playlists).toLowerCase() === key,
      ).length;
      if (existingCount >= 4) continue;

      attemptedGenresRef.add(key);
      searchSpotifyCatalog(`genre:${genre} ${genre}`, { limit: 8, types: 'track' })
        .then((res) => {
          if (res.tracks.length > 0) {
            const tagged = res.tracks.map((t) => ({ ...t, genre }));
            setSpotifyGenreTracks((prev) => ({ ...prev, [genre]: tagged }));
            onRegisterTracks(tagged);
          }
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGenre, genreAffinities, spotifyConfigured]);

  const handleSaveMix = (mix: SpecializedGenrePlaylist) => {
    onSaveGenrePlaylist(mix);
    setSavedMixIds((prev) => new Set(prev).add(mix.id));
  };

  // Deterministic reactive bar heights for the Home Waveform mode card
  const homeWaveFrame =
    layoutMode === 'waveform'
      ? computeReactiveAudioFrame({
          trackId: currentTrack.id,
          bpm: currentTrack.bpm,
          currentTimeSec,
          isPlaying: true,
          binCount: 40,
        })
      : null;

  const existingPlaylistNames = useMemo(
    () => new Set(playlists.map((p) => p.name.toLowerCase())),
    [playlists],
  );

  return (
    <div className={spacingClass}>
      {/* Dominant Focal Anchor: Now Playing Editorial Spotlight (adapts live to Player Mode) */}
      <section
        aria-label="Featured listening spotlight"
        data-home-player-mode={layoutMode}
        className={`relative overflow-hidden sonara-radius border p-6 sm:p-8 lg:p-10 transition-all duration-300 ${
          layoutMode === 'neon'
            ? 'bg-[#090B12] text-white'
            : 'border-[var(--sonara-border)] bg-[var(--sonara-surface)]'
        }`}
        style={
          layoutMode === 'neon'
            ? {
                borderColor: `${currentTrack.accentHex}77`,
                boxShadow: `0 0 56px -18px ${currentTrack.accentHex}66`,
              }
            : undefined
        }
      >
        {(preferences.dynamicArtworkBg || layoutMode === 'neon') && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 ${
              layoutMode === 'neon' ? 'opacity-40' : 'opacity-25'
            }`}
            style={{
              background: `radial-gradient(circle at 82% 25%, ${currentTrack.accentHex}88, transparent 58%)`,
            }}
          />
        )}

        <div
          className={`relative z-10 grid grid-cols-1 ${
            layoutMode === 'text' ? 'max-w-3xl mx-auto text-center' : 'lg:grid-cols-12'
          } gap-8 items-center`}
        >
          <div className={layoutMode === 'text' ? 'space-y-5' : 'lg:col-span-7 space-y-5'}>
            <div
              className={`flex flex-wrap items-center gap-2 ${
                layoutMode === 'text' ? 'justify-center' : 'justify-between'
              }`}
            >
              <p
                className={`text-xs font-medium ${
                  layoutMode === 'neon' ? 'text-white/65' : 'text-[var(--sonara-text-muted)]'
                }`}
              >
                {greeting}, {greetingName} · {currentTrack.album} · {currentTrack.bitrateLabel}
              </p>
            </div>

            <h1
              className={`font-display font-semibold tracking-tight text-balance leading-[1.08] ${
                layoutMode === 'text'
                  ? 'text-4xl sm:text-6xl'
                  : 'text-3xl sm:text-5xl'
              }`}
            >
              {currentTrack.title}
            </h1>
            <p
              className={`text-base ${
                layoutMode === 'neon' ? 'text-white/75' : 'text-[var(--sonara-text-muted)]'
              }`}
            >
              {currentTrack.artist} · {resolveTrackGenre(currentTrack, playlists) || currentTrack.genre} · {currentTrack.year}
            </p>

            {preferences.widgets.showLyricsPreview && activeLyricLine && (
              <p
                className={`text-sm border-t pt-3 ${
                  layoutMode === 'text'
                    ? 'max-w-xl mx-auto text-base italic border-[var(--sonara-border)] text-[var(--sonara-text)]/90'
                    : layoutMode === 'neon'
                      ? 'max-w-xl border-white/15 text-white/85'
                      : 'max-w-xl border-[var(--sonara-border)] text-[var(--sonara-text)]/85'
                }`}
              >
                “{activeLyricLine.text}”
              </p>
            )}

            <div
              className={`flex flex-wrap items-center gap-3 pt-1 ${
                layoutMode === 'text' ? 'justify-center' : ''
              }`}
            >
              <button
                type="button"
                onClick={onTogglePlay}
                className="px-6 py-2.5 rounded-lg text-sm font-medium flex items-center gap-2 transition-transform active:scale-[0.98] whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--sonara-accent)',
                  color: 'var(--sonara-accent-contrast)',
                }}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4" fill="currentColor" />
                ) : (
                  <Play className="w-4 h-4" fill="currentColor" />
                )}
                <span>{isPlaying ? 'Pause Track' : 'Listen Now'}</span>
              </button>

              <button
                type="button"
                onClick={onExpandPlayer}
                className={`px-4 py-2.5 rounded-lg text-sm font-medium border transition-opacity whitespace-nowrap ${
                  layoutMode === 'neon'
                    ? 'border-white/20 bg-white/10 text-white hover:bg-white/15'
                    : 'border-[var(--sonara-border)] bg-[var(--sonara-surface-elevated)] hover:opacity-90'
                }`}
              >
                Full-Screen Player
              </button>

              <button
                type="button"
                onClick={onOpenLyrics}
                className={`px-4 py-2.5 rounded-lg text-sm font-medium border transition-colors flex items-center gap-2 whitespace-nowrap ${
                  layoutMode === 'neon'
                    ? 'border-white/20 text-white/90 hover:bg-white/10'
                    : 'border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)]'
                }`}
              >
                <MicVocal className="w-4 h-4" />
                <span>Live Lyrics</span>
              </button>

              <button
                type="button"
                onClick={onRandomDiscovery}
                className={`px-4 py-2.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  layoutMode === 'neon'
                    ? 'text-white/70 hover:text-white hover:bg-white/10'
                    : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)]'
                }`}
              >
                <Shuffle className="w-4 h-4" />
                <span>Surprise Me</span>
              </button>
            </div>

            {/* Inline Quick Player Mode Switcher */}
            <div
              className={`flex flex-wrap items-center gap-1.5 pt-2 ${
                layoutMode === 'text' ? 'justify-center' : ''
              }`}
            >
              <span
                className={`text-[11px] font-medium mr-1 ${
                  layoutMode === 'neon' ? 'text-white/55' : 'text-[var(--sonara-text-muted)]'
                }`}
              >
                Player Mode:
              </span>
              {HOME_PLAYER_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeLayout(m.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                    layoutMode === m.id
                      ? 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                      : layoutMode === 'neon'
                        ? 'bg-white/10 text-white/75 hover:text-white'
                        : 'bg-[var(--sonara-bg)]/70 text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {layoutMode !== 'text' && (
            <div className="lg:col-span-5 flex justify-center lg:justify-end">
              {layoutMode === 'vinyl' ? (
                <button
                  type="button"
                  onClick={onExpandPlayer}
                  aria-label={`Open vinyl player for ${currentTrack.title}`}
                  className="group relative w-60 h-60 sm:w-68 sm:h-68 flex items-center justify-center focus-visible:outline-none"
                >
                  <div
                    className={`w-full h-full rounded-full p-5 shadow-2xl border border-white/15 animate-vinyl-spin ${
                      isPlaying ? '' : 'animate-vinyl-paused'
                    }`}
                    style={{
                      background:
                        'repeating-radial-gradient(circle at center, #101216 0px, #101216 3px, #1f232c 4px, #101216 6px)',
                    }}
                  >
                    <div className="w-full h-full rounded-full flex items-center justify-center relative">
                      <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full overflow-hidden border-4 border-[#0b0c10] shadow-lg relative">
                        <ArtworkImage
                          src={currentTrack.artworkUrl}
                          alt={`${currentTrack.title} vinyl center label`}
                          accentHex={currentTrack.accentHex}
                          shape="circle"
                          className="w-full h-full"
                        />
                        <div className="absolute inset-0 m-auto w-3.5 h-3.5 rounded-full bg-[#0b0c10] border border-white/30" />
                      </div>
                    </div>
                  </div>
                  <div
                    aria-hidden="true"
                    className="hidden sm:block absolute -top-2 right-1 w-16 h-32 pointer-events-none origin-top-right transition-transform duration-500"
                    style={{ transform: isPlaying ? 'rotate(22deg)' : 'rotate(4deg)' }}
                  >
                    <div className="w-5 h-5 rounded-full bg-zinc-700 border-2 border-zinc-400 ml-auto shadow" />
                    <div className="w-1 h-22 bg-gradient-to-b from-zinc-300 to-zinc-500 ml-auto mr-2 -mt-1 rounded-full" />
                    <div className="w-2.5 h-4 bg-[var(--sonara-accent)] ml-auto mr-1.5 -mt-1 rounded-sm" />
                  </div>
                </button>
              ) : layoutMode === 'waveform' && homeWaveFrame ? (
                <div className="w-full max-w-md p-5 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-bg)]/80 space-y-4">
                  <div className="flex items-center gap-3.5">
                    <ArtworkImage
                      src={currentTrack.artworkUrl}
                      alt={currentTrack.title}
                      accentHex={currentTrack.accentHex}
                      shape={artworkShape}
                      className="w-14 h-14 shrink-0 border border-[var(--sonara-border)]"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-mono-tabular text-[var(--sonara-accent)]">
                        WAVEFORM DECK · {currentTrack.bpm} BPM
                      </div>
                      <div className="text-sm font-semibold truncate">{currentTrack.title}</div>
                      <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                        {formatDuration(currentTimeSec)} / {formatDuration(currentTrack.durationSec)}
                      </div>
                    </div>
                  </div>
                  <div
                    role="slider"
                    aria-label="Waveform progress"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(currentTrack.durationSec)}
                    aria-valuenow={Math.round(currentTimeSec)}
                    tabIndex={0}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      onSeek(ratio * currentTrack.durationSec);
                    }}
                    className="h-24 flex items-center gap-[3px] cursor-pointer select-none"
                  >
                    {Array.from({ length: 36 }, (_, idx) => {
                      const ratio = idx / 36;
                      const level = (homeWaveFrame.freq[idx] || 40) / 255;
                      const hPct = Math.max(16, Math.min(96, Math.round((0.2 + level * 0.85) * 100)));
                      return (
                        <span
                          key={idx}
                          className="flex-1 rounded-full transition-all duration-150"
                          style={{
                            height: `${hPct}%`,
                            backgroundColor:
                              ratio <= progressRatio
                                ? currentTrack.accentHex
                                : 'rgba(148,155,168,0.3)',
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              ) : layoutMode === 'minimalist' ? (
                <div className="w-full max-w-sm p-5 border border-[var(--sonara-border)] bg-[var(--sonara-bg)] space-y-4">
                  <div className="flex items-center gap-4">
                    <ArtworkImage
                      src={currentTrack.artworkUrl}
                      alt={currentTrack.title}
                      accentHex={currentTrack.accentHex}
                      shape="square"
                      className="w-16 h-16 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-mono-tabular text-[10px] uppercase tracking-widest text-[var(--sonara-text-muted)]">
                        Minimalist Monitor
                      </div>
                      <div className="text-sm font-semibold truncate mt-0.5">{currentTrack.title}</div>
                      <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                        {currentTrack.artist}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 border-t border-[var(--sonara-border)] pt-3 font-mono-tabular text-[11px]">
                    <div>
                      <div className="text-[var(--sonara-text-muted)]">TEMPO</div>
                      <div className="font-medium mt-0.5">{currentTrack.bpm} BPM</div>
                    </div>
                    <div>
                      <div className="text-[var(--sonara-text-muted)]">TIME</div>
                      <div className="font-medium mt-0.5">{formatDuration(currentTimeSec)}</div>
                    </div>
                    <div>
                      <div className="text-[var(--sonara-text-muted)]">FORMAT</div>
                      <div className="font-medium mt-0.5 truncate">
                        {currentTrack.bitrateLabel.split(' ')[0]}
                      </div>
                    </div>
                  </div>
                </div>
              ) : layoutMode === 'neon' ? (
                <button
                  type="button"
                  onClick={onExpandPlayer}
                  aria-label={`Open neon player for ${currentTrack.title}`}
                  className="group p-1.5 sonara-radius transition-transform duration-300 hover:scale-[1.02]"
                  style={{
                    background: `linear-gradient(135deg, ${currentTrack.accentHex}, var(--sonara-accent))`,
                    boxShadow: `0 0 44px -8px ${currentTrack.accentHex}aa`,
                  }}
                >
                  <div className="w-56 h-56 sm:w-64 sm:h-64 sonara-radius overflow-hidden">
                    <ArtworkImage
                      src={currentTrack.artworkUrl}
                      alt={`${currentTrack.title} album cover`}
                      accentHex={currentTrack.accentHex}
                      shape={artworkShape}
                      className="w-full h-full"
                    />
                  </div>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onExpandPlayer}
                  aria-label={`Open full-screen player for ${currentTrack.title}`}
                  className="group relative w-56 h-56 sm:w-64 sm:h-64 sonara-radius overflow-hidden border border-[var(--sonara-border)] shadow-2xl"
                >
                  <ArtworkImage
                    src={currentTrack.artworkUrl}
                    alt={`${currentTrack.title} album cover`}
                    accentHex={currentTrack.accentHex}
                    shape={artworkShape}
                    className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                  />
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Live Genre Tracker / Listening DNA */}
      <section
        aria-label="Your listening taste tracker"
        data-testid="home-genre-tracker"
        className="sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Radio className="w-4 h-4" style={{ color: 'var(--sonara-accent)' }} />
            <h2 className="font-display text-base sm:text-lg font-semibold tracking-tight">
              Your Listening DNA
            </h2>
            <span className="text-xs text-[var(--sonara-text-muted)] hidden sm:inline">
              · Live genre tracking across {history.length} recent{' '}
              {history.length === 1 ? 'play' : 'plays'} &amp; {likedTrackIds.size} likes
            </span>
          </div>
          {genreAffinities[0] && (
            <span className="text-xs font-mono-tabular text-[var(--sonara-text-muted)]">
              Top Genre:{' '}
              <strong style={{ color: genreAffinities[0].accentHex }}>
                {genreAffinities[0].genre} ({genreAffinities[0].sharePercent}%)
              </strong>
            </span>
          )}
        </div>

        {/* Proportional Taste Spectrum Bar */}
        <div
          aria-hidden="true"
          className="h-2.5 w-full rounded-full overflow-hidden flex gap-0.5 bg-[var(--sonara-bg)]"
        >
          {genreAffinities.slice(0, 5).map((item) => (
            <div
              key={item.genre}
              className="h-full transition-all duration-500 first:rounded-l-full last:rounded-r-full"
              style={{
                width: `${Math.max(4, item.sharePercent)}%`,
                backgroundColor: item.accentHex,
              }}
              title={`${item.genre}: ${item.sharePercent}%`}
            />
          ))}
        </div>

        {/* Interactive Genre Affinity Chips */}
        <div className="flex flex-wrap items-center gap-2">
          {genreAffinities.slice(0, 5).map((item, idx) => {
            const isSelected = activeGenre.toLowerCase() === item.genre.toLowerCase();
            return (
              <button
                key={item.genre}
                type="button"
                onClick={() => setSelectedGenre(item.genre)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-all flex items-center gap-2 ${
                  isSelected
                    ? 'bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text)]'
                    : 'border-[var(--sonara-border)] bg-[var(--sonara-bg)]/60 text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:border-[var(--sonara-text-muted)]/40'
                }`}
                style={isSelected ? { borderColor: item.accentHex } : undefined}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: item.accentHex }}
                />
                <span>{item.genre}</span>
                <span className="font-mono-tabular text-[11px] opacity-75">
                  {item.sharePercent}%
                </span>
                {idx === 0 && (
                  <span className="text-[10px] uppercase tracking-wider opacity-60 hidden sm:inline">
                    #1
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Specialized Playlists Generated for Your Top Genres */}
      {specializedMixes.length > 0 && (
        <section
          aria-label="Specialized playlists for your genres"
          data-testid="home-genre-playlists"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="font-display text-xl font-semibold tracking-tight flex items-center gap-2">
                <Sparkles className="w-4 h-4" style={{ color: 'var(--sonara-accent)' }} />
                <span>Made for Your Rotation</span>
              </h2>
              <p className="text-xs text-[var(--sonara-text-muted)] mt-0.5">
                Specialized playlists automatically tailored to the genres you listen to most
              </p>
            </div>
            <span className="text-xs font-mono-tabular text-[var(--sonara-text-muted)]">
              Updated live
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
            {specializedMixes.map((mix, idx) => {
              const isSaved =
                savedMixIds.has(mix.id) || existingPlaylistNames.has(mix.title.toLowerCase());
              return (
                <div
                  key={mix.id}
                  data-testid={`genre-mix-card-${idx}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpenGenrePlaylist(mix)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenGenrePlaylist(mix);
                    }
                  }}
                  className="group relative flex flex-col justify-between p-4 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] transition-colors space-y-3.5 overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sonara-accent)]"
                >
                  {/* Subtle top ambient accent edge */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-1 opacity-85"
                    style={{ backgroundColor: mix.accentHex }}
                  />

                  <div className="space-y-3.5">
                    <div className="relative aspect-square w-full overflow-hidden rounded-lg">
                      <ArtworkImage
                        src={mix.artworkUrl}
                        alt={mix.title}
                        accentHex={mix.accentHex}
                        shape={artworkShape}
                        className="w-full h-full transition-transform duration-300 group-hover:scale-[1.04]"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent"
                      />

                      {/* Genre Rank Overlay */}
                      <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-md text-[10px] font-mono-tabular font-semibold text-white border border-white/15">
                        #{idx + 1} · {mix.genre}
                        {mix.sharePercent > 0 ? ` (${mix.sharePercent}%)` : ''}
                      </div>

                      {/* One-Click Play Mix Floating Action */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlayTrackList(mix.tracks);
                        }}
                        aria-label={`Play ${mix.title}`}
                        className="absolute bottom-3 right-3 w-11 h-11 rounded-full flex items-center justify-center shadow-xl transition-transform duration-200 group-hover:scale-105 active:scale-95"
                        style={{
                          backgroundColor: mix.accentHex,
                          color: getContrastTextForHex(mix.accentHex),
                        }}
                      >
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </button>
                    </div>

                    <div>
                      <div className="font-display text-base font-semibold truncate group-hover:underline">
                        {mix.title}
                      </div>
                      <p className="text-xs text-[var(--sonara-text-muted)] line-clamp-2 mt-1 leading-relaxed">
                        {mix.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--sonara-border)]/70">
                    <span className="text-[11px] font-mono-tabular text-[var(--sonara-text-muted)]">
                      {mix.tracks.length} tracks
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSaveMix(mix);
                      }}
                      disabled={isSaved}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 transition-colors ${
                        isSaved
                          ? 'bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] cursor-default'
                          : 'bg-[var(--sonara-bg)] text-[var(--sonara-text)] hover:opacity-85 border border-[var(--sonara-border)]'
                      }`}
                    >
                      {isSaved ? (
                        <>
                          <BookmarkCheck className="w-3.5 h-3.5" style={{ color: mix.accentHex }} />
                          <span>Saved</span>
                        </>
                      ) : (
                        <>
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          <span>Save Mix</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Editorial Charts Row: Songs of the Week / Month + Top Songs by Genre */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left: Songs of the Week / Month */}
        <section
          aria-label="Songs of the Week and Month"
          data-testid="home-period-charts"
          className="xl:col-span-6 h-full sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] overflow-hidden flex flex-col"
        >
          <div className="px-5 py-4 border-b border-[var(--sonara-border)] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4" style={{ color: 'var(--sonara-accent)' }} />
              <h2 className="font-display text-lg font-semibold tracking-tight">
                {chartPeriod === 'week' ? 'Songs of the Week' : 'Songs of the Month'}
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <div
                role="tablist"
                aria-label="Chart time window"
                className="inline-flex p-0.5 rounded-lg bg-[var(--sonara-bg)] border border-[var(--sonara-border)]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartPeriod === 'week'}
                  onClick={() => setChartPeriod('week')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    chartPeriod === 'week'
                      ? 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                      : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                  }`}
                >
                  This Week
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartPeriod === 'month'}
                  onClick={() => setChartPeriod('month')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    chartPeriod === 'month'
                      ? 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                      : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                  }`}
                >
                  This Month
                </button>
              </div>

              {periodChart.length > 0 && (
                <button
                  type="button"
                  onClick={() => onPlayTrackList(periodChart.map((e) => e.track))}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)] transition-colors flex items-center gap-1"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Play All</span>
                </button>
              )}
            </div>
          </div>

          {/* #1 Spotlight Feature Banner */}
          {periodChart[0] && (
            <div
              className="relative px-5 py-4 border-b border-[var(--sonara-border)] flex items-center gap-4 overflow-hidden"
              style={{
                background: `linear-gradient(110deg, ${periodChart[0].track.accentHex}22 0%, transparent 65%)`,
              }}
            >
              <button
                type="button"
                onClick={() => onPlayTrack(periodChart[0].track)}
                aria-label={`Play #1 song ${periodChart[0].track.title}`}
                className="relative shrink-0 group"
              >
                <ArtworkImage
                  src={periodChart[0].track.artworkUrl}
                  alt={periodChart[0].track.title}
                  accentHex={periodChart[0].track.accentHex}
                  shape={artworkShape}
                  className="w-16 h-16 shadow-lg"
                />
                <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 rounded-md flex items-center justify-center transition-opacity">
                  <Play className="w-5 h-5 text-white fill-current" />
                </span>
              </button>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span
                    className="text-[10px] font-mono-tabular uppercase tracking-wider font-semibold px-2 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--sonara-accent)',
                      color: 'var(--sonara-accent-contrast)',
                    }}
                  >
                    {periodChart[0].badge}
                  </span>
                  <span className="text-[11px] text-[var(--sonara-text-muted)] truncate">
                    {periodChart[0].metricLabel}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onPlayTrack(periodChart[0].track)}
                  className="block text-left font-display text-lg font-semibold truncate mt-1 hover:underline"
                >
                  {periodChart[0].track.title}
                </button>
                <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                  {periodChart[0].track.artist} · {periodChart[0].track.album}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onPlayTrack(periodChart[0].track)}
                aria-label={`Play ${periodChart[0].track.title}`}
                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-transform hover:scale-105"
                style={{
                  backgroundColor: 'var(--sonara-accent)',
                  color: 'var(--sonara-accent-contrast)',
                }}
              >
                <Play className="w-4 h-4 fill-current ml-0.5" />
              </button>
            </div>
          )}

          {/* Ranked #02 - #05 */}
          <div className="divide-y divide-[var(--sonara-border)]">
            {periodChart.slice(1).map((entry) => {
              const liked = likedTrackIds.has(entry.track.id);
              const isCurrent = entry.track.id === currentTrack.id;
              return (
                <div
                  key={`${chartPeriod}-${entry.track.id}`}
                  onContextMenu={(e) => onOpenContextMenu(e, entry.track)}
                  className="flex items-center gap-3.5 px-5 py-3 hover:bg-[var(--sonara-surface-elevated)] transition-colors group"
                >
                  <span className="font-mono-tabular text-xs font-semibold text-[var(--sonara-text-muted)] w-5 text-right shrink-0">
                    {String(entry.rank).padStart(2, '0')}
                  </span>

                  <button
                    type="button"
                    onClick={() => onPlayTrack(entry.track)}
                    className="relative shrink-0"
                    aria-label={`Play ${entry.track.title}`}
                  >
                    <ArtworkImage
                      src={entry.track.artworkUrl}
                      alt={entry.track.title}
                      accentHex={entry.track.accentHex}
                      shape={artworkShape}
                      className="w-10 h-10"
                    />
                    <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 rounded-md flex items-center justify-center transition-opacity">
                      <Play className="w-3.5 h-3.5 text-white fill-current" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onPlayTrack(entry.track)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div
                      className="text-sm font-medium truncate"
                      style={isCurrent ? { color: 'var(--sonara-accent)' } : undefined}
                    >
                      {entry.track.title}
                    </div>
                    <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                      {entry.track.artist} · {entry.metricLabel}
                    </div>
                  </button>

                  <span className="hidden sm:inline text-[11px] font-medium px-2 py-0.5 rounded bg-[var(--sonara-bg)] border border-[var(--sonara-border)] text-[var(--sonara-text-muted)] shrink-0">
                    {entry.badge}
                  </span>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleLike(entry.track.id)}
                      aria-label={liked ? `Unlike ${entry.track.title}` : `Like ${entry.track.title}`}
                      className="p-1.5 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                    >
                      <Heart
                        className="w-3.5 h-3.5"
                        style={liked ? { color: 'var(--sonara-accent)' } : undefined}
                        fill={liked ? 'currentColor' : 'none'}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddToQueue(entry.track)}
                      aria-label={`Add ${entry.track.title} to queue`}
                      className="p-1.5 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: Top Songs by Genre */}
        <section
          aria-label="Top songs by genre"
          data-testid="home-top-by-genre"
          className="xl:col-span-6 h-full sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] overflow-hidden flex flex-col"
        >
          <div className="px-5 py-4 border-b border-[var(--sonara-border)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4" style={{ color: 'var(--sonara-accent)' }} />
                <h2 className="font-display text-lg font-semibold tracking-tight">
                  Top Songs in {activeGenre}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {spotifyConfigured && (
                  <button
                    type="button"
                    onClick={() => void handleLoadLiveGenreCuts(activeGenre)}
                    disabled={genreLoading === activeGenre}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] transition-colors flex items-center gap-1.5"
                  >
                    {genreLoading === activeGenre && (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    )}
                    <span>Spotify Cuts</span>
                  </button>
                )}

                {topSongsInGenre.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onPlayTrackList(topSongsInGenre.map((e) => e.track))}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)] transition-colors flex items-center gap-1"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>Play Genre</span>
                  </button>
                )}
              </div>
            </div>

            {/* Wrapped Genre Selector Tabs */}
            <div
              role="tablist"
              aria-label="Select genre chart"
              className="flex flex-wrap items-center gap-1.5"
            >
              {availableGenres.map((genre) => {
                const selected = genre.toLowerCase() === activeGenre.toLowerCase();
                return (
                  <button
                    key={genre}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setSelectedGenre(genre)}
                    className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                      selected
                        ? 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                        : 'bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                    }`}
                  >
                    {genre}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Genre Context Bar */}
          {activeGenreAffinity && (
            <div className="px-5 py-2.5 bg-[var(--sonara-bg)]/50 border-b border-[var(--sonara-border)] flex items-center justify-between gap-2 text-xs text-[var(--sonara-text-muted)]">
              <span className="truncate">{activeGenreAffinity.tagline}</span>
              <span className="font-mono-tabular shrink-0">
                {activeGenreAffinity.sharePercent}% of your taste
              </span>
            </div>
          )}

          {/* Ranked Genre Tracks */}
          {genreLoading === activeGenre && topSongsInGenre.length === 0 ? (
            <div className="px-5 py-12 text-center text-xs text-[var(--sonara-text-muted)] flex flex-col items-center gap-2">
              <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--sonara-accent)' }} />
              <span>Loading top {activeGenre} tracks from Spotify...</span>
            </div>
          ) : topSongsInGenre.length === 0 ? (
            <div className="px-5 py-12 text-center text-xs text-[var(--sonara-text-muted)]">
              No tracks loaded for {activeGenre} yet. Search any {activeGenre} track to add it to your rotation.
            </div>
          ) : (
            <div className="divide-y divide-[var(--sonara-border)]">
              {topSongsInGenre.map((entry) => {
                const liked = likedTrackIds.has(entry.track.id);
                const isCurrent = entry.track.id === currentTrack.id;
                return (
                  <div
                    key={`${activeGenre}-${entry.track.id}`}
                    onContextMenu={(e) => onOpenContextMenu(e, entry.track)}
                    className="flex items-center gap-3.5 px-5 py-3 hover:bg-[var(--sonara-surface-elevated)] transition-colors group"
                  >
                    <span
                      className="font-mono-tabular text-xs font-semibold w-5 text-right shrink-0"
                      style={
                        entry.rank === 1
                          ? { color: activeGenreAffinity?.accentHex || 'var(--sonara-accent)' }
                          : { color: 'var(--sonara-text-muted)' }
                      }
                    >
                      {String(entry.rank).padStart(2, '0')}
                    </span>

                    <button
                      type="button"
                      onClick={() => onPlayTrack(entry.track)}
                      className="relative shrink-0"
                      aria-label={`Play ${entry.track.title}`}
                    >
                      <ArtworkImage
                        src={entry.track.artworkUrl}
                        alt={entry.track.title}
                        accentHex={entry.track.accentHex}
                        shape={artworkShape}
                        className="w-10 h-10"
                      />
                      <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 rounded-md flex items-center justify-center transition-opacity">
                        <Play className="w-3.5 h-3.5 text-white fill-current" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onPlayTrack(entry.track)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div
                        className="text-sm font-medium truncate"
                        style={isCurrent ? { color: 'var(--sonara-accent)' } : undefined}
                      >
                        {entry.track.title}
                      </div>
                      <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                        {entry.track.artist} · {entry.metricLabel}
                      </div>
                    </button>

                    <span className="hidden sm:inline text-[11px] font-medium px-2 py-0.5 rounded bg-[var(--sonara-bg)] border border-[var(--sonara-border)] text-[var(--sonara-text-muted)] shrink-0">
                      {entry.badge}
                    </span>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleLike(entry.track.id)}
                        aria-label={liked ? `Unlike ${entry.track.title}` : `Like ${entry.track.title}`}
                        className="p-1.5 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                      >
                        <Heart
                          className="w-3.5 h-3.5"
                          style={liked ? { color: 'var(--sonara-accent)' } : undefined}
                          fill={liked ? 'currentColor' : 'none'}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddToQueue(entry.track)}
                        aria-label={`Add ${entry.track.title} to queue`}
                        className="p-1.5 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Grounded Footer Bar */}
          <div className="mt-auto px-5 py-3.5 border-t border-[var(--sonara-border)] bg-[var(--sonara-bg)]/40 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[var(--sonara-text-muted)]">
              {topSongsInGenre.length === 1
                ? `1 ${activeGenre} track ranked`
                : `${topSongsInGenre.length} ${activeGenre} tracks ranked`}
              {spotifyGenreTracks[activeGenre]?.length
                ? ` · Includes live catalog cuts`
                : ''}
            </span>
            {spotifyConfigured && (
              <button
                type="button"
                onClick={() => void handleLoadLiveGenreCuts(activeGenre)}
                disabled={genreLoading === activeGenre}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] transition-colors flex items-center gap-1.5"
              >
                {genreLoading === activeGenre ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" style={{ color: '#1DB954' }} />
                )}
                <span>
                  {spotifyGenreTracks[activeGenre]?.length
                    ? `Refresh ${activeGenre} Spotify Cuts`
                    : `Load Live ${activeGenre} Spotify Cuts`}
                </span>
              </button>
            )}
          </div>
        </section>
      </div>

      {/* Curated Playlists */}
      {preferences.widgets.showDailyMix && (
        <section aria-label="Curated playlists" className="space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-xl font-semibold tracking-tight">
              Curated Playlists
            </h2>
            <span className="text-xs text-[var(--sonara-text-muted)]">
              {playlists.length} {playlists.length === 1 ? 'playlist' : 'playlists'}
            </span>
          </div>

          {playlists.length === 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 animate-pulse">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="p-4 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-3"
                >
                  <div className="w-full aspect-square rounded-lg bg-[var(--sonara-surface-elevated)]" />
                  <div className="h-4 w-2/3 rounded bg-[var(--sonara-surface-elevated)]" />
                  <div className="h-3 w-full rounded bg-[var(--sonara-surface-elevated)]" />
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
              {playlists.slice(0, 8).map((pl) => (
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
                  className="group text-left p-4 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] transition-colors space-y-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <ArtworkImage
                    src={pl.artworkUrl}
                    alt={pl.name}
                    accentHex={pl.accentHex}
                    shape={artworkShape}
                    className="w-full aspect-square"
                  />
                  <div className="space-y-1">
                    <div className="font-display text-base font-semibold truncate">{pl.name}</div>
                    <p className="text-xs text-[var(--sonara-text-muted)] line-clamp-2">
                      {pl.description}
                    </p>
                    <div className="text-[11px] font-mono-tabular text-[var(--sonara-text-muted)] pt-1">
                      {pl.curator} · {pl.totalTracks ?? pl.trackIds.length} tracks
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Recently Played & Curated Track List */}
      {preferences.widgets.showRecentRail && tracks.length > 0 && (
        <section aria-label="Track catalog" className="space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-xl font-semibold tracking-tight">
              Curated Rotation &amp; Recent Tracks
            </h2>
            <span className="text-xs text-[var(--sonara-text-muted)]">
              Right-click any row for options
            </span>
          </div>

          <div className="sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] overflow-hidden">
            <div className="divide-y divide-[var(--sonara-border)]">
              {tracks.slice(0, 8).map((trk, idx) => {
                const active = trk.id === currentTrack.id;
                const liked = likedTrackIds.has(trk.id);
                return (
                  <div
                    key={trk.id}
                    onContextMenu={(e) => onOpenContextMenu(e, trk)}
                    className={`flex items-center gap-4 px-4 ${
                      preferences.density === 'compact' ? 'py-2' : 'py-3'
                    } hover:bg-[var(--sonara-surface-elevated)] transition-colors group`}
                  >
                    <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)] w-5 text-right shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>

                    <button
                      type="button"
                      onClick={() => onPlayTrack(trk)}
                      aria-label={`Play ${trk.title} by ${trk.artist}`}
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
                        <Play className="w-4 h-4 text-white" fill="currentColor" />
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
                        {trk.artist} · {trk.album}
                      </div>
                    </button>

                    <span className="hidden md:inline text-xs text-[var(--sonara-text-muted)] shrink-0">
                      {resolveTrackGenre(trk, playlists) || trk.genre}
                    </span>

                    <span className="hidden lg:inline font-mono-tabular text-xs text-[var(--sonara-text-muted)] w-16 text-right shrink-0">
                      {trk.bpm} BPM
                    </span>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleLike(trk.id)}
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
                      <button
                        type="button"
                        onClick={(e) => onOpenContextMenu(e, trk)}
                        aria-label={`More options for ${trk.title}`}
                        className="p-2 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                    </div>

                    <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)] w-11 text-right shrink-0">
                      {formatDuration(trk.durationSec)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}