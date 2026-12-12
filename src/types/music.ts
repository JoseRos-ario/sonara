export type NavSection =
  | 'home'
  | 'search'
  | 'discover'
  | 'library'
  | 'playlists'
  | 'artist'
  | 'lyrics'
  | 'visualizer'
  | 'audio'
  | 'themes'
  | 'profile';

export type PlayerLayoutMode =
  | 'large'
  | 'vinyl'
  | 'waveform'
  | 'minimalist'
  | 'neon'
  | 'text';

export type VisualizerMode =
  | 'spectrum'
  | 'circular'
  | 'waveform'
  | 'particles'
  | 'fluid'
  | 'ambient'
  | 'bars'
  | 'retro'
  | 'minimalist';

export type ThemeMode = 'dark' | 'light' | 'amoled';
export type CardShape = 'sharp' | 'balanced' | 'soft';
export type FontChoice = 'jakarta' | 'outfit' | 'fraunces' | 'mono';
export type ArtworkShape = 'square' | 'rounded' | 'circle';
export type SidebarPosition = 'left' | 'right' | 'compact';
export type MiniPlayerPosition = 'bottom' | 'floating';
export type LayoutDensity = 'comfortable' | 'compact';
export type IconStyle = 'stroke' | 'bold' | 'minimal';
export type RepeatMode = 'off' | 'all' | 'one';
export type LyricsStatus = 'synchronized' | 'unsynchronized' | 'unavailable';
export type LyricsStyle = 'classic' | 'cinema' | 'karaoke' | 'focus' | 'timecode';
export type BigScreenLyricsVariant =
  | 'editorial'
  | 'poster'
  | 'neon'
  | 'minimal'
  | 'typewriter'
  | 'karaoke';
export type BigScreenLyricsPalette =
  | 'umber'
  | 'album'
  | 'midnight'
  | 'emerald'
  | 'crimson'
  | 'obsidian';

export interface LyricWord {
  text: string;
  startSec: number;
  endSec: number;
}

export interface LyricLine {
  id: string;
  timeSec: number;
  endSec: number;
  text: string;
  words: LyricWord[];
}

export interface LyricsPayload {
  status: LyricsStatus;
  lines: LyricLine[];
  plainText: string;
  source: string;
}

export interface SynthProfile {
  rootHz: number;
  chordSemitones: number[][];
  bpm: number;
  waveform: OscillatorType;
  filterCutoffHz: number;
}

export interface Track {
  id: string;
  spotifyUri?: string;
  appleMusicId?: string;
  title: string;
  artist: string;
  artistId: string;
  album: string;
  albumId: string;
  artworkUrl: string;
  accentHex: string;
  durationSec: number;
  year: number;
  genre: string;
  mood: 'Focus' | 'Late Night' | 'Euphoric' | 'Melancholic' | 'Energetic' | 'Ambient';
  decade: '1990s' | '2000s' | '2010s' | '2020s';
  bpm: number;
  bitrateLabel: string;
  isHiddenGem?: boolean;
  isNewRelease?: boolean;
  isTrending?: boolean;
  previewUrl?: string | null;
  source: 'sonara' | 'spotify' | 'apple';
  syncedLrc?: string | null;
  plainLyrics?: string | null;
  synth?: SynthProfile;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  year: number;
  genre: string;
  artworkUrl: string;
  accentHex: string;
  trackIds: string[];
  source: 'sonara' | 'spotify' | 'apple';
}

export interface Artist {
  id: string;
  name: string;
  genre: string;
  monthlyListeners: string;
  artworkUrl: string;
  bio: string;
  followed?: boolean;
  source: 'sonara' | 'spotify' | 'apple';
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  curator: string;
  artworkUrl: string;
  accentHex: string;
  trackIds: string[];
  totalTracks?: number;
  source: 'sonara' | 'spotify' | 'apple' | 'custom';
}

export interface ThemeConfig {
  id: string;
  name: string;
  mode: ThemeMode;
  accentColor: string;
  bgColor: string;
  surfaceColor: string;
  glassOpacity: number;
  blurIntensity: number;
  cornerRadius: number;
  cardShape: CardShape;
  fontFamily: FontChoice;
  isBuiltIn?: boolean;
}

export interface EqProfile {
  id: string;
  name: string;
  bands: number[]; // 10 bands: 32, 64, 125, 250, 500, 1k, 2k, 4k, 8k, 16k
  bass: number;
  mids: number;
  treble: number;
  isBuiltIn?: boolean;
}

export interface ShortcutMap {
  playPause: string;
  nextTrack: string;
  prevTrack: string;
  toggleMute: string;
  toggleQueue: string;
  toggleFullscreen: string;
  openLyrics: string;
}

export interface WidgetVisibility {
  showRecentRail: boolean;
  showDailyMix: boolean;
  showSessionMetrics: boolean;
  showLyricsPreview: boolean;
}

export interface UserPreferences {
  playerLayout: PlayerLayoutMode;
  sidebarPosition: SidebarPosition;
  miniPlayerPosition: MiniPlayerPosition;
  density: LayoutDensity;
  artworkShape: ArtworkShape;
  dynamicArtworkBg: boolean;
  blurredArtwork: boolean;
  animationsEnabled: boolean;
  iconStyle: IconStyle;
  lyricsStyle: LyricsStyle;
  lyricsFont: FontChoice;
  lyricsSize: number;
  lyricsLineHeight: number;
  lyricsHighlightColor: string;
  karaokeMode: boolean;
  bigScreenVariant?: BigScreenLyricsVariant;
  bigScreenPalette?: BigScreenLyricsPalette;
  bigScreenAccent?: string;
  bigScreenScale?: number;
  bigScreenGrain?: boolean;
  bigScreenParticles?: boolean;
  bigScreenShowNextLine?: boolean;
  bigScreenWordPop?: boolean;
  crossfadeSec: number;
  normalizeVolume: boolean;
  visualizerMode: VisualizerMode;
  visualizerEnabled: boolean;
  visualizerSensitivity: number;
  libraryViewMode: 'grid' | 'list';
  widgets: WidgetVisibility;
  shortcuts: ShortcutMap;
}

export interface UserProfileData {
  displayName: string;
  bio: string;
  avatarUrl: string;
  favoriteGenres: string[];
  favoriteArtists: string[];
}

export interface SpotifyAccountProfile {
  id: string;
  displayName: string;
  email: string;
  product: string;
  country: string;
  avatarUrl: string;
  followers: number;
}

export interface SpotifyAuthStatus {
  connected: boolean;
  configured: boolean;
  redirectUri: string;
  profile: SpotifyAccountProfile | null;
}

export interface AppleMusicAuthStatus {
  connected: boolean;
  configured: boolean;
  catalogAvailable: boolean;
  storefront: string;
}

export type PlaybackSourceKind = 'spotify-full' | 'apple-full' | 'preview' | 'synth';

export interface SpotifyDevice {
  id: string;
  name: string;
  type: string;
  is_active: boolean;
  volume_percent: number;
}

export interface HistoryEntry {
  trackId: string;
  playedAt: string;
  durationListenedSec: number;
}
