import { Check, Copy, Disc3, ExternalLink, MicVocal, Palette, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import type { SpotifyAuthStatus } from '../types/music';

interface OnboardingModalProps {
  open: boolean;
  spotifyStatus: SpotifyAuthStatus;
  spotifyConnecting: boolean;
  spotifyError: string | null;
  onConnectSpotify: () => void;
  onContinueDemo: () => void;
}

export function OnboardingModal({
  open,
  spotifyStatus,
  spotifyConnecting,
  spotifyError,
  onConnectSpotify,
  onContinueDemo,
}: OnboardingModalProps) {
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Connect Spotify to SONARA"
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
                style={{ animationDuration: '2.8s', borderColor: '#1DB95466' }}
              />
              <span
                aria-hidden="true"
                className="absolute inset-1.5 rounded-full border border-[var(--sonara-accent)]/45"
              />
              <span
                className="relative w-10 h-10 rounded-full border flex items-center justify-center"
                style={{
                  backgroundColor: '#1DB95424',
                  borderColor: '#1DB95499',
                }}
              >
                <ShieldCheck className="w-5 h-5 text-[#1DB954]" />
              </span>
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-balance">
                Connect your Spotify listening ecosystem
              </h2>
              <p className="text-sm text-[var(--sonara-text-muted)] leading-relaxed">
                SONARA uses OAuth 2.0 Authorization Code with PKCE on a secure server backend. Your Spotify credentials stay private on the server, never exposed in browser code.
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
              <div className="font-semibold">Spotify Studio Sync</div>
              <p className="text-[var(--sonara-text-muted)]">
                Stream via Web Playback SDK, track your genre DNA, and manage playlists in one studio.
              </p>
            </div>
          </div>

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

          {spotifyError && (
            <p role="alert" className="text-xs text-rose-400 leading-relaxed">
              {spotifyError}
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
          </div>
        </div>
      </div>
    </div>
  );
}