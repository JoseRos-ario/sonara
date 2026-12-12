import { Check, Copy, Disc3, ExternalLink, MicVocal, Music2, Palette, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import type { AppleMusicAuthStatus, SpotifyAuthStatus } from '../types/music';

interface OnboardingModalProps {
  open: boolean;
  spotifyStatus: SpotifyAuthStatus;
  appleStatus: AppleMusicAuthStatus;
  spotifyConnecting: boolean;
  appleConnecting: boolean;
  spotifyError: string | null;
  appleError: string | null;
  onConnectSpotify: () => void;
  onConnectAppleMusic: () => void;
  onContinueDemo: () => void;
}

export function OnboardingModal({
  open,
  spotifyStatus,
  appleStatus,
  spotifyConnecting,
  appleConnecting,
  spotifyError,
  appleError,
  onConnectSpotify,
  onConnectAppleMusic,
  onContinueDemo,
}: OnboardingModalProps) {
  const [activeService, setActiveService] = useState<'spotify' | 'apple'>('spotify');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const callbackUri =
    spotifyStatus.redirectUri || `${window.location.origin}/auth/callback`;

  const copyCallback = async () => {
    try {
      await navigator.clipboard.writeText(callbackUri);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const isApple = activeService === 'apple';
  const accentHex = isApple ? '#FA243C' : '#1DB954';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Connect music services to SONARA"
        className="w-full max-w-2xl rounded-2xl border border-[var(--sonara-border)] bg-[var(--sonara-surface)] text-[var(--sonara-text)] overflow-hidden shadow-2xl"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--sonara-border)]">
          <div className="flex items-center gap-2.5">
            <span
              className="w-7 h-7 rounded-lg flex items-center justify-center font-display font-bold text-sm"
              style={{
                backgroundColor: 'var(--sonara-accent)',
                color: 'var(--sonara-accent-contrast)',
              }}
            >
              S
            </span>
            <span className="font-display font-semibold tracking-[0.14em] text-sm">
              SONARA
            </span>
          </div>

          <div
            role="tablist"
            aria-label="Choose music service"
            className="inline-flex p-0.5 rounded-lg bg-[var(--sonara-bg)] border border-[var(--sonara-border)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isApple}
              onClick={() => setActiveService('spotify')}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                !isApple
                  ? 'bg-[#1DB954] text-black'
                  : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
              }`}
            >
              <span>Spotify</span>
              {spotifyStatus.connected && <Check className="w-3 h-3" />}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isApple}
              onClick={() => setActiveService('apple')}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                isApple
                  ? 'bg-[#FA243C] text-white'
                  : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
              }`}
            >
              <span>Apple Music</span>
              {appleStatus.connected && <Check className="w-3 h-3" />}
            </button>
          </div>

          <button
            type="button"
            onClick={onContinueDemo}
            aria-label="Close onboarding modal"
            className="p-2 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full border animate-ping"
                style={{ animationDuration: '2.8s', borderColor: `${accentHex}66` }}
              />
              <span
                aria-hidden="true"
                className="absolute inset-1.5 rounded-full border border-[var(--sonara-accent)]/45"
              />
              <span
                className="relative w-10 h-10 rounded-full border flex items-center justify-center"
                style={{
                  backgroundColor: `${accentHex}24`,
                  borderColor: `${accentHex}99`,
                }}
              >
                {isApple ? (
                  <Music2 className="w-5 h-5" style={{ color: accentHex }} />
                ) : (
                  <ShieldCheck className="w-5 h-5" style={{ color: accentHex }} />
                )}
              </span>
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-balance">
                {isApple
                  ? 'Connect your Apple Music library'
                  : 'Connect your Spotify listening ecosystem'}
              </h2>
              <p className="text-sm text-[var(--sonara-text-muted)] leading-relaxed">
                {isApple
                  ? 'Search the live Apple Music catalog and play AAC previews right away, or sign in with Apple MusicKit JS to sync personal playlists and stream full tracks.'
                  : 'SONARA uses OAuth 2.0 Authorization Code with PKCE on a secure server backend. Your Spotify credentials stay private on the server, never exposed in browser code.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-xs">
            <div className="p-3.5 rounded-xl bg-[var(--sonara-bg)] border border-[var(--sonara-border)] space-y-1.5">
              <Disc3 className="w-4 h-4 text-[var(--sonara-accent)]" />
              <div className="font-semibold">6 Player Layouts</div>
              <p className="text-[var(--sonara-text-muted)]">
                Switch seamlessly between Vinyl, Waveform, Large Art, Minimalist, Neon, and Text.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--sonara-bg)] border border-[var(--sonara-border)] space-y-1.5">
              <MicVocal className="w-4 h-4 text-[var(--sonara-accent)]" />
              <div className="font-semibold">Live Synced Lyrics</div>
              <p className="text-[var(--sonara-text-muted)]">
                Spoken word-by-word pop-ups, Big-Screen styles, tap-to-seek, and custom timing.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--sonara-bg)] border border-[var(--sonara-border)] space-y-1.5">
              <Palette className="w-4 h-4 text-[var(--sonara-accent)]" />
              <div className="font-semibold">Spotify + Apple Music</div>
              <p className="text-[var(--sonara-text-muted)]">
                Search both catalogs, track your genre DNA, and keep your playlists in one studio.
              </p>
            </div>
          </div>

          {/* Service Configuration Reference */}
          {isApple ? (
            <div className="p-4 rounded-xl bg-[var(--sonara-bg)] border border-[var(--sonara-border)] space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-medium">
                <span className="flex items-center gap-2">
                  <Music2 className="w-4 h-4 text-[#FA243C]" />
                  <span>Apple MusicKit JS v3 Status</span>
                </span>
                <span className="font-mono-tabular text-[11px] text-emerald-400">
                  Live Catalog Ready
                </span>
              </div>
              <p className="text-xs text-[var(--sonara-text-muted)] leading-relaxed">
                {appleStatus.configured
                  ? 'Apple Developer MusicKit keys are active on the server. Click Connect with Apple Music below to sign in and sync your playlists.'
                  : 'Apple Music catalog search and previews work immediately. For full-track streaming & personal playlist sync, add APPLE_MUSIC_TEAM_ID, APPLE_MUSIC_KEY_ID, and APPLE_MUSIC_PRIVATE_KEY in Settings > Secrets.'}
              </p>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-[var(--sonara-bg)] border border-[var(--sonara-border)] space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium">
                <ShieldCheck className="w-4 h-4 text-[#1DB954]" />
                <span>Spotify OAuth 2.0 PKCE Callback URI</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <code className="font-mono-tabular text-xs text-[var(--sonara-text-muted)] truncate">
                  {callbackUri}
                </code>
                <button
                  type="button"
                  onClick={copyCallback}
                  className="px-2.5 py-1 rounded-md text-xs border border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)] flex items-center gap-1 shrink-0"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          )}

          {((!isApple && spotifyError) || (isApple && appleError)) && (
            <p role="alert" className="text-xs text-rose-400 leading-relaxed">
              {isApple ? appleError : spotifyError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={onContinueDemo}
              className="px-4 py-2.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)] transition-colors"
            >
              Explore Studio Catalog Now
            </button>

            {isApple ? (
              <button
                type="button"
                onClick={onConnectAppleMusic}
                disabled={appleConnecting}
                className="px-5 py-2.5 rounded-lg text-xs font-semibold bg-[#FA243C] text-white hover:opacity-90 disabled:opacity-50 flex items-center gap-2 whitespace-nowrap"
              >
                <Music2 className="w-3.5 h-3.5" />
                <span>
                  {appleStatus.connected
                    ? 'Apple Music Connected'
                    : appleConnecting
                      ? 'Authorizing Apple Music...'
                      : 'Connect with Apple Music'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onConnectSpotify}
                disabled={spotifyConnecting}
                className="px-5 py-2.5 rounded-lg text-xs font-semibold bg-[#1DB954] text-black hover:opacity-90 disabled:opacity-50 flex items-center gap-2 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>
                  {spotifyStatus.connected
                    ? 'Spotify Connected'
                    : spotifyConnecting
                      ? 'Waiting for Spotify...'
                      : 'Connect with Spotify'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
