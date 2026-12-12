import { useState } from 'react';
import { Check, Disc3, Info, Layers, Mic, Music2, RotateCcw, Save, Sliders, Volume2 } from 'lucide-react';
import { sonaraAudioEngine, type StemSplitMode } from '../lib/audioEngine';
import type { EqProfile, Track, UserPreferences } from '../types/music';
import { computeEqBandsFromMacros, EQ_FREQUENCIES } from '../utils/musicLogic';

interface AudioSettingsViewProps {
  activeTrack: Track;
  eqProfiles: EqProfile[];
  activeEqId: string;
  bands: number[];
  bass: number;
  mids: number;
  treble: number;
  preferences: UserPreferences;
  spotifyRemoteActive: boolean;
  onSelectEqProfile: (profile: EqProfile) => void;
  onUpdateBand: (index: number, value: number) => void;
  onUpdateMacros: (patch: { bass?: number; mids?: number; treble?: number }) => void;
  onResetEq: () => void;
  onSaveEqProfile: (name: string) => void;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
}

const FREQ_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];

export function AudioSettingsView({
  activeTrack,
  eqProfiles,
  activeEqId,
  bands,
  bass,
  mids,
  treble,
  preferences,
  spotifyRemoteActive,
  onSelectEqProfile,
  onUpdateBand,
  onUpdateMacros,
  onResetEq,
  onSaveEqProfile,
  onUpdatePreferences,
}: AudioSettingsViewProps) {
  const [newProfileName, setNewProfileName] = useState('');
  const [savedBanner, setSavedBanner] = useState(false);
  const [stemMode, setStemMode] = useState<StemSplitMode>(() => sonaraAudioEngine.getStemMode());
  const [tapeRate, setTapeRate] = useState<number>(() => sonaraAudioEngine.getPlaybackRate());

  const handleSelectStem = (mode: StemSplitMode) => {
    setStemMode(mode);
    sonaraAudioEngine.setStemMode(mode);
  };

// REPLACE WITH THIS:
  const handleChangeTapeRate = (rate: number) => {
    const rounded = Number(rate.toFixed(2));
    setTapeRate(rounded);
    sonaraAudioEngine.setPlaybackRate(rounded);
  };

  const effectiveBands = computeEqBandsFromMacros(bands, bass, mids, treble);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newProfileName.trim();
    if (!cleaned) return;
    onSaveEqProfile(cleaned);
    setNewProfileName('');
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 2400);
  };
  return (
    <section aria-label="Audio Settings and Equalizer" className="space-y-8 max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Audio Engine & EQ</h1>
          <p className="text-sm text-[var(--sonara-text-muted)] mt-1">
            Precision 10-band parametric shaping, crossfade, and signal path diagnostics.
          </p>
        </div>


// REPLACE WITH THIS:
        <button
          type="button"
          onClick={() => {
            onResetEq();
            handleSelectStem('full');
            handleChangeTapeRate(1.0);
          }}
          className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Flat</span>
        </button>
      </div>

      {/* Honest Audio Pipeline Notice */}
      <div className="p-4 rounded-xl border border-[var(--sonara-border)] bg-[var(--sonara-surface)] flex items-start gap-3">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-[var(--sonara-accent)]" />
        <div className="text-xs leading-relaxed text-[var(--sonara-text-muted)]">
          <span className="font-medium text-[var(--sonara-text)]">
            {spotifyRemoteActive
              ? 'Spotify Connect remote playback active.'
              : 'Web Audio DSP pipeline active (10-band BiquadFilterNode chain).'}
          </span>{' '}
          {spotifyRemoteActive
            ? 'Equalizer sliders and audio processing cannot modify encrypted Spotify Connect or DRM-protected external device streams. Switch output to SONARA Web Audio to audition live DSP changes.'
            : 'Real-time EQ adjustments apply directly to SONARA’s Web Audio engine. When controlling external Spotify Connect devices, Spotify enforces hardware/app-native EQ rather than browser DSP.'}
        </div>
      </div>

      {/* Live Stem Splitter & Varispeed Tape Deck */}
      <div className="p-6 rounded-2xl border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Layers className="w-4 h-4 text-[var(--sonara-accent)]" />
            <span>Live Stem Splitter & Varispeed Deck</span>
          </div>
          <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)]">
            {spotifyRemoteActive
              ? 'Unavailable on remote Spotify stream'
              : `Mode: ${stemMode.toUpperCase()} · ${tapeRate.toFixed(2)}x`}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(
            [
              {
                id: 'full',
                label: 'Full Mix',
                desc: 'Original stereo master',
                icon: Music2,
              },
              {
                id: 'karaoke',
                label: 'Karaoke (No Vocals)',
                desc: 'L−R center vocal removal',
                icon: Disc3,
              },
              {
                id: 'vocals',
                label: 'Vocal / Center Focus',
                desc: 'L+R presence bandpass',
                icon: Mic,
              },
              {
                id: 'bass',
                label: 'Sub & Bass Isolate',
                desc: '180 Hz low-end groove',
                icon: Volume2,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = stemMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={spotifyRemoteActive}
                onClick={() => handleSelectStem(item.id)}
                className={`p-3.5 rounded-xl border text-left transition-colors flex flex-col gap-1.5 disabled:opacity-40 ${
                  active
                    ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)]'
                    : 'border-[var(--sonara-border)] bg-[var(--sonara-bg)] hover:bg-[var(--sonara-surface-elevated)]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--sonara-text)]">
                    {item.label}
                  </span>
                  <Icon
                    className={`w-3.5 h-3.5 ${
                      active ? 'text-[var(--sonara-accent)]' : 'text-[var(--sonara-text-muted)]'
                    }`}
                  />
                </div>
                <span className="text-[11px] text-[var(--sonara-text-muted)]">{item.desc}</span>
              </button>
            );
          })}
        </div>

        {/* Varispeed Tape Speed Control */}
        <div className="pt-4 border-t border-[var(--sonara-border)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <label htmlFor="tape-speed-slider" className="text-[var(--sonara-text-muted)]">
              Varispeed Tape Pitch & Tempo (Analog pitch-linked speed)
            </label>
            <div className="flex items-center gap-1.5">
              {[
                { label: '0.82x Chopped', val: 0.82 },
                { label: '1.00x Normal', val: 1.0 },
                { label: '1.15x Nightcore', val: 1.15 },
              ].map((preset) => (
                <button
                  key={preset.val}
                  type="button"
                  disabled={spotifyRemoteActive}
                  onClick={() => handleChangeTapeRate(preset.val)}
                  className={`px-2.5 py-1 rounded text-[11px] font-mono-tabular border transition-colors disabled:opacity-40 ${
                    Math.abs(tapeRate - preset.val) < 0.01
                      ? 'border-[var(--sonara-accent)] bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                      : 'border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <input
            id="tape-speed-slider"
            type="range"
            min={0.75}
            max={1.25}
            step={0.01}
            disabled={spotifyRemoteActive}
            value={tapeRate}
            onChange={(e) => handleChangeTapeRate(Number(e.target.value))}
            className="sonara-range w-full disabled:opacity-40"
          />
        </div>
      </div>

      {/* Preset Profiles Selector */}
      <div className="space-y-3">
        <div className="text-xs font-medium text-[var(--sonara-text-muted)]">Equalizer Profiles</div>
        <div className="flex flex-wrap gap-2">
          {eqProfiles.map((profile) => {
            const active = activeEqId === profile.id;
            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => onSelectEqProfile(profile)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[var(--sonara-accent)] bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                    : 'border-[var(--sonara-border)] bg-[var(--sonara-surface)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                }`}
              >
                {profile.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* 10-Band Precision Fader Console */}
      <div className="p-6 rounded-2xl border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Sliders className="w-4 h-4 text-[var(--sonara-accent)]" />
            <span>10-Band Frequency Console</span>
          </div>
          <span className="font-mono-tabular text-xs text-[var(--sonara-text-muted)]">
            Range: −12 dB to +12 dB
          </span>
        </div>

        <div className="grid grid-cols-5 sm:grid-cols-10 gap-3 pt-2">
          {EQ_FREQUENCIES.map((freq, idx) => {
            const rawVal = bands[idx] ?? 0;
            const effectiveVal = effectiveBands[idx] ?? 0;
            return (
              <div key={freq} className="flex flex-col items-center gap-2.5">
                <span className="font-mono-tabular text-[11px] text-[var(--sonara-text)]">
                  {effectiveVal > 0 ? `+${effectiveVal}` : effectiveVal}
                </span>

                <div className="h-36 flex items-center justify-center">
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={rawVal}
                    onChange={(e) => onUpdateBand(idx, Number(e.target.value))}
                    aria-label={`${FREQ_LABELS[idx]} Hz equalizer gain`}
                    className="sonara-range w-28 -rotate-90"
                  />
                </div>

                <span className="font-mono-tabular text-[11px] text-[var(--sonara-text-muted)]">
                  {FREQ_LABELS[idx]}
                </span>
              </div>
            );
          })}
        </div>

        {/* Bass / Mids / Treble Macro Trims */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-5 border-t border-[var(--sonara-border)]">
          {[
            { id: 'bass', label: 'Bass Shelf (32–125 Hz)', value: bass, onChange: (v: number) => onUpdateMacros({ bass: v }) },
            { id: 'mids', label: 'Midrange Presence (250 Hz–2 kHz)', value: mids, onChange: (v: number) => onUpdateMacros({ mids: v }) },
            { id: 'treble', label: 'Treble Air (4–16 kHz)', value: treble, onChange: (v: number) => onUpdateMacros({ treble: v }) },
          ].map((macro) => (
            <div key={macro.id} className="space-y-2">
              <div className="flex justify-between text-xs">
                <label htmlFor={`eq-macro-${macro.id}`} className="text-[var(--sonara-text-muted)]">
                  {macro.label}
                </label>
                <span className="font-mono-tabular font-medium">
                  {macro.value > 0 ? `+${macro.value}` : macro.value} dB
                </span>
              </div>
              <input
                id={`eq-macro-${macro.id}`}
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={macro.value}
                onChange={(e) => macro.onChange(Number(e.target.value))}
                className="sonara-range w-full"
              />
            </div>
          ))}
        </div>

        {/* Save Custom EQ Profile */}
        <form
          onSubmit={handleSaveProfile}
          className="pt-5 border-t border-[var(--sonara-border)] flex flex-wrap items-center gap-3"
        >
          <input
            type="text"
            value={newProfileName}
            onChange={(e) => setNewProfileName(e.target.value)}
            placeholder="Name your custom EQ curve (e.g. Studio Headphones)..."
            maxLength={60}
            aria-label="Custom EQ profile name"
            className="flex-1 min-w-[220px] px-3.5 py-2 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)] focus:outline-none focus:ring-2 focus:ring-[var(--sonara-accent)]"
          />
          <button
            type="submit"
            disabled={!newProfileName.trim()}
            className="px-4 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
            style={{
              backgroundColor: 'var(--sonara-accent)',
              color: 'var(--sonara-accent-contrast)',
            }}
          >
            {savedBanner ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            <span>{savedBanner ? 'Profile Saved' : 'Save EQ Profile'}</span>
          </button>
        </form>
      </div>

      {/* Crossfade, Normalization & Stream Quality */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-5">
          <h2 className="font-display text-base font-semibold">Playback Transitions</h2>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <label htmlFor="crossfade-slider" className="text-[var(--sonara-text-muted)]">
                Crossfade between tracks
              </label>
              <span className="font-mono-tabular font-medium">
                {preferences.crossfadeSec === 0 ? 'Off' : `${preferences.crossfadeSec}s`}
              </span>
            </div>
            <input
              id="crossfade-slider"
              type="range"
              min={0}
              max={12}
              step={1}
              value={preferences.crossfadeSec}
              onChange={(e) =>
                onUpdatePreferences({ crossfadeSec: Number(e.target.value) })
              }
              className="sonara-range w-full"
            />
          </div>

          <div className="flex items-center justify-between gap-4 pt-3 border-t border-[var(--sonara-border)]">
            <div>
              <div className="text-sm font-medium">Volume Normalization</div>
              <div className="text-xs text-[var(--sonara-text-muted)]">
                Target −14 LUFS loudness consistency on supported local playback.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={preferences.normalizeVolume}
              aria-label="Toggle volume normalization"
              onClick={() =>
                onUpdatePreferences({ normalizeVolume: !preferences.normalizeVolume })
              }
              className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${
                preferences.normalizeVolume
                  ? 'bg-[var(--sonara-accent)]'
                  : 'bg-[var(--sonara-surface-elevated)] border border-[var(--sonara-border)]'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                  preferences.normalizeVolume ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="p-5 rounded-xl border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-4">
          <h2 className="font-display text-base font-semibold">Playback Quality Information</h2>
          <dl className="space-y-2.5 text-xs">
            <div className="flex justify-between">
              <dt className="text-[var(--sonara-text-muted)]">Active Track</dt>
              <dd className="font-medium truncate max-w-[200px]">{activeTrack.title}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--sonara-text-muted)]">Reported Format</dt>
              <dd className="font-mono-tabular">{activeTrack.bitrateLabel}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--sonara-text-muted)]">Active Pipeline</dt>
              <dd className="font-mono-tabular">
                {spotifyRemoteActive ? 'Spotify Connect API' : 'Web Audio 32-bit Float'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--sonara-text-muted)]">DSP Status</dt>
              <dd className="font-mono-tabular">
                {spotifyRemoteActive ? 'Bypassed (Remote Stream)' : 'Active (10-Band EQ)'}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}
