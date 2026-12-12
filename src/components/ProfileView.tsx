import { useState } from 'react';
import { Check, Cloud, Copy, ExternalLink, Heart, LogOut, Music2, Palette, Play, Save, ShieldCheck } from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import type {
  AppleMusicAuthStatus,
  HistoryEntry,
  SpotifyAuthStatus,
  ThemeConfig,
  Track,
  UserProfileData,
} from '../types/music';
import { ArtworkImage } from './ArtworkImage';

const AVATAR_CHOICES = [
  { label: 'Studio Listener', url: '/src/assets/images/avatar_sonara_listener_1797024553732.jpg' },
  { label: 'Nocturne Chrome', url: '/src/assets/images/album_nocturne_chrome_1797024547824.jpg' },
  { label: 'Velvet Horizon', url: '/src/assets/images/album_velvet_horizon_1797024548718.jpg' },
  { label: 'Solar Drift', url: '/src/assets/images/album_solar_drift_1797024550326.jpg' },
  { label: 'Analog Ritual', url: '/src/assets/images/album_analog_ritual_1797024550512.jpg' },
];

interface ProfileViewProps {
  profile: UserProfileData;
  firebaseUser: FirebaseUser | null;
  cloudSyncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  spotifyStatus: SpotifyAuthStatus;
  spotifyConnecting: boolean;
  spotifyError: string | null;
  appleStatus: AppleMusicAuthStatus;
  appleConnecting: boolean;
  appleError: string | null;
  likedTrackIds: Set<string>;
  likedCount: number;
  customThemeCount: number;
  themes: ThemeConfig[];
  activeThemeId: string;
  sessionMinutes: number;
  tracksPlayedCount: number;
  history: HistoryEntry[];
  allTracks: Track[];
  onSaveProfile: (next: UserProfileData) => void;
  onSelectTheme: (id: string) => void;
  onSignInGoogle: () => void;
  onSignOutGoogle: () => void;
  onConnectSpotify: () => void;
  onDisconnectSpotify: () => void;
  onConnectAppleMusic: () => void;
  onDisconnectAppleMusic: () => void;
  onPlayTrack: (track: Track) => void;
}

export function ProfileView({
  profile,
  firebaseUser,
  cloudSyncStatus,
  spotifyStatus,
  spotifyConnecting,
  spotifyError,
  appleStatus,
  appleConnecting,
  appleError,
  likedTrackIds,
  likedCount,
  customThemeCount,
  themes,
  activeThemeId,
  sessionMinutes,
  tracksPlayedCount,
  history,
  allTracks,
  onSaveProfile,
  onSelectTheme,
  onSignInGoogle,
  onSignOutGoogle,
  onConnectSpotify,
  onDisconnectSpotify,
  onConnectAppleMusic,
  onDisconnectAppleMusic,
  onPlayTrack,
}: ProfileViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl);
  const [genresText, setGenresText] = useState(profile.favoriteGenres.join(', '));
  const [artistsText, setArtistsText] = useState(profile.favoriteArtists.join(', '));
  const [savedToast, setSavedToast] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);

  const trackMap = new Map(allTracks.map((t) => [t.id, t]));
  const favoriteTracks = allTracks.filter((t) => likedTrackIds.has(t.id));
  const callbackUri =
    spotifyStatus.redirectUri || `${window.location.origin}/auth/callback`;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveProfile({
      ...profile,
      avatarUrl: avatarUrl || profile.avatarUrl,
      displayName: displayName.trim().slice(0, 80) || 'Listener',
      bio: bio.trim().slice(0, 280),
      favoriteGenres: genresText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10),
      favoriteArtists: artistsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12),
    });
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 2400);
  };

  const handleCopyCallback = async () => {
    try {
      await navigator.clipboard.writeText(callbackUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <section aria-label="Listener Profile and Integrations" className="space-y-8 max-w-5xl">
      {/* Header Identity Card */}
      <div className="p-6 sm:p-8 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] flex flex-col sm:flex-row items-start sm:items-center gap-6">
        <ArtworkImage
          src={spotifyStatus.profile?.avatarUrl || firebaseUser?.photoURL || profile.avatarUrl}
          alt={profile.displayName}
          shape="circle"
          className="w-24 h-24 shrink-0 border-2 border-[var(--sonara-border)]"
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="text-xs text-[var(--sonara-text-muted)]">
            SONARA Listener Profile · {firebaseUser ? 'Cloud Sync Active' : 'Local Profile'}
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-tight truncate">
            {profile.displayName}
          </h1>
          <p className="text-sm text-[var(--sonara-text-muted)] max-w-2xl leading-relaxed">
            {profile.bio}
          </p>
        </div>
      </div>

      {/* Listening Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Liked Tracks', value: String(likedCount) },
          { label: 'Tracks Played', value: String(tracksPlayedCount) },
          { label: 'Session Listening', value: `${sessionMinutes.toFixed(1)} min` },
          { label: 'Saved Themes', value: String(customThemeCount) },
        ].map((metric) => (
          <div
            key={metric.label}
            className="p-4 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)]"
          >
            <div className="text-xs text-[var(--sonara-text-muted)]">{metric.label}</div>
            <div className="font-mono-tabular text-2xl font-semibold mt-1">{metric.value}</div>
          </div>
        ))}
      </div>

      {/* Integrations: Spotify, Apple Music & Firebase Cloud Sync */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Spotify OAuth Card */}
        <div className="p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold">Spotify Account</h2>
                <p className="text-xs text-[var(--sonara-text-muted)] mt-1">
                  {spotifyStatus.connected
                    ? `Connected as ${spotifyStatus.profile?.displayName} (${spotifyStatus.profile?.product || 'account'})`
                    : 'Connect via OAuth 2.0 PKCE for playlists, saved albums, search, and Spotify Connect playback.'}
                </p>
              </div>
              <ShieldCheck className="w-5 h-5 text-[#1DB954] shrink-0" />
            </div>

            <div className="p-3 rounded-lg bg-[var(--sonara-bg)] border border-[var(--sonara-border)] space-y-1.5">
              <div className="text-[11px] text-[var(--sonara-text-muted)]">
                Registered Redirect URI
              </div>
              <div className="flex items-center justify-between gap-2">
                <code className="font-mono-tabular text-[11px] truncate text-[var(--sonara-text)]">
                  {callbackUri}
                </code>
                <button
                  type="button"
                  onClick={handleCopyCallback}
                  aria-label="Copy Spotify callback URI"
                  className="p-1.5 rounded hover:bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] shrink-0"
                >
                  {copiedUri ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {spotifyError && (
              <p role="alert" className="text-xs text-rose-400 leading-relaxed">
                {spotifyError}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {spotifyStatus.connected ? (
              <button
                type="button"
                onClick={onDisconnectSpotify}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)] flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Disconnect Spotify</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onConnectSpotify}
                disabled={spotifyConnecting}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-[#1DB954] text-black hover:opacity-90 disabled:opacity-50 flex items-center gap-2 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{spotifyConnecting ? 'Authorizing...' : 'Connect Spotify'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Apple Music (MusicKit JS) Card */}
        <div
          data-testid="profile-apple-music-card"
          className="p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] flex flex-col justify-between gap-4"
        >
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold">Apple Music</h2>
                <p className="text-xs text-[var(--sonara-text-muted)] mt-1">
                  {appleStatus.connected
                    ? `Connected via MusicKit JS (${appleStatus.storefront.toUpperCase()} storefront). Library playlists and full tracks are active.`
                    : 'Live Apple Music catalog search & AAC previews are active now. Sign in with MusicKit JS to sync your library & stream full tracks.'}
                </p>
              </div>
              <Music2 className="w-5 h-5 text-[#FA243C] shrink-0" />
            </div>

            <div className="p-3 rounded-lg bg-[var(--sonara-bg)] border border-[var(--sonara-border)] space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--sonara-text-muted)]">Catalog &amp; Previews</span>
                <span className="font-mono-tabular text-emerald-400">Active</span>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--sonara-text-muted)]">MusicKit Account Sync</span>
                <span className="font-mono-tabular text-[var(--sonara-text)]">
                  {appleStatus.connected
                    ? 'Connected'
                    : appleStatus.configured
                      ? 'Ready to Sign In'
                      : 'Needs Developer Keys'}
                </span>
              </div>
            </div>

            {appleError && (
              <p role="alert" className="text-xs text-rose-400 leading-relaxed">
                {appleError}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {appleStatus.connected ? (
              <button
                type="button"
                onClick={onDisconnectAppleMusic}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)] flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Disconnect Apple Music</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onConnectAppleMusic}
                disabled={appleConnecting}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-[#FA243C] text-white hover:opacity-90 disabled:opacity-50 flex items-center gap-2 whitespace-nowrap"
              >
                <Music2 className="w-3.5 h-3.5" />
                <span>{appleConnecting ? 'Authorizing...' : 'Connect Apple Music'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Firebase Cross-Device Sync Card */}
        <div className="p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold">Cloud Preference Sync</h2>
                <p className="text-xs text-[var(--sonara-text-muted)] mt-1">
                  {firebaseUser
                    ? `Signed in as ${firebaseUser.displayName || firebaseUser.email}. Themes, EQ profiles, and preferences sync automatically.`
                    : 'Sign in with Google to synchronize your themes, custom EQ profiles, collections, and layout preferences across devices.'}
                </p>
              </div>
              <Cloud className="w-5 h-5 text-[var(--sonara-accent)] shrink-0" />
            </div>

            <div className="text-xs text-[var(--sonara-text-muted)]">
              Sync status:{' '}
              <span className="font-medium text-[var(--sonara-text)] capitalize">
                {firebaseUser ? cloudSyncStatus : 'Local browser storage only'}
              </span>
            </div>
          </div>

          <div className="pt-1">
            {firebaseUser ? (
              <button
                type="button"
                onClick={onSignOutGoogle}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)] flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out of Cloud Sync</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignInGoogle}
                className="px-4 py-2 rounded-lg text-xs font-medium flex items-center gap-2"
                style={{
                  backgroundColor: 'var(--sonara-accent)',
                  color: 'var(--sonara-accent-contrast)',
                }}
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>Sign in with Google to Sync</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Edit Profile Form */}
      <form
        onSubmit={handleSubmit}
        className="p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-5"
      >
        <h2 className="font-display text-lg font-semibold">Edit Listener Profile</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="profile-name" className="block text-xs text-[var(--sonara-text-muted)] mb-1.5">
              Display Name
            </label>
            <input
              id="profile-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={80}
              required
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
            />
          </div>

          <div>
            <label htmlFor="profile-genres" className="block text-xs text-[var(--sonara-text-muted)] mb-1.5">
              Favorite Genres (comma-separated)
            </label>
            <input
              id="profile-genres"
              type="text"
              value={genresText}
              onChange={(e) => setGenresText(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="profile-artists" className="block text-xs text-[var(--sonara-text-muted)] mb-1.5">
              Favorite Artists (comma-separated)
            </label>
            <input
              id="profile-artists"
              type="text"
              value={artistsText}
              onChange={(e) => setArtistsText(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
            />
          </div>

          <div className="md:col-span-2">
            <div className="block text-xs text-[var(--sonara-text-muted)] mb-2">
              Profile Picture
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {AVATAR_CHOICES.map((choice) => (
                <button
                  key={choice.url}
                  type="button"
                  onClick={() => setAvatarUrl(choice.url)}
                  aria-label={`Select avatar ${choice.label}`}
                  className={`rounded-full p-0.5 border-2 transition-transform ${
                    avatarUrl === choice.url
                      ? 'border-[var(--sonara-accent)] scale-105'
                      : 'border-transparent opacity-75 hover:opacity-100'
                  }`}
                >
                  <ArtworkImage
                    src={choice.url}
                    alt={choice.label}
                    shape="circle"
                    className="w-11 h-11"
                  />
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="profile-bio" className="block text-xs text-[var(--sonara-text-muted)] mb-1.5">
              Listener Bio
            </label>
            <textarea
              id="profile-bio"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={280}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            className="px-5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5"
            style={{
              backgroundColor: 'var(--sonara-accent)',
              color: 'var(--sonara-accent-contrast)',
            }}
          >
            {savedToast ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            <span>{savedToast ? 'Profile Saved' : 'Save Profile'}</span>
          </button>
        </div>
      </form>

      {/* Profile Theme Selector */}
      <div className="p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-4">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-[var(--sonara-accent)]" />
          <h2 className="font-display text-lg font-semibold">Profile Theme</h2>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {themes.map((t) => {
            const active = t.id === activeThemeId;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTheme(t.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium border flex items-center gap-2 transition-colors ${
                  active
                    ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)]'
                    : 'border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                }`}
              >
                <span className="w-3 h-3 rounded-full" style={{ backgroundColor: t.accentColor }} />
                <span>{t.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Favorite Tracks & Recently Played Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-3">
          <div className="flex items-center gap-2">
            <Heart className="w-4 h-4 text-[var(--sonara-accent)]" />
            <h2 className="font-display text-lg font-semibold">Favorite Tracks</h2>
          </div>
          {favoriteTracks.length === 0 ? (
            <p className="text-xs text-[var(--sonara-text-muted)]">
              Like tracks anywhere in SONARA to pin them to your profile.
            </p>
          ) : (
            <div className="divide-y divide-[var(--sonara-border)]">
              {favoriteTracks.slice(0, 6).map((trk) => (
                <button
                  key={trk.id}
                  type="button"
                  onClick={() => onPlayTrack(trk)}
                  className="w-full flex items-center gap-3 py-2.5 text-left hover:opacity-80"
                >
                  <ArtworkImage
                    src={trk.artworkUrl}
                    alt={trk.title}
                    accentHex={trk.accentHex}
                    className="w-9 h-9 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">{trk.title}</div>
                    <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                      {trk.artist}
                    </div>
                  </div>
                  <Play className="w-3.5 h-3.5 text-[var(--sonara-accent)] shrink-0" fill="currentColor" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-3">
          <h2 className="font-display text-lg font-semibold">Recent Listening Activity</h2>
          {history.length === 0 ? (
            <p className="text-xs text-[var(--sonara-text-muted)]">
              Play any track to start recording your listening session.
            </p>
          ) : (
            <div className="divide-y divide-[var(--sonara-border)]">
              {history.slice(0, 6).map((entry, idx) => {
                const trk = trackMap.get(entry.trackId);
                if (!trk) return null;
                return (
                  <button
                    key={`${entry.trackId}-${idx}`}
                    type="button"
                    onClick={() => onPlayTrack(trk)}
                    className="w-full flex items-center justify-between py-2.5 text-left hover:opacity-80"
                  >
                    <div className="text-sm font-medium truncate">
                      {trk.title}{' '}
                      <span className="text-[var(--sonara-text-muted)] font-normal">
                        · {trk.artist}
                      </span>
                    </div>
                    <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)]">
                      {entry.playedAt}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
