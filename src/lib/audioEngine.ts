import type { Track } from '../types/music';
import { EQ_FREQUENCIES } from '../utils/musicLogic';

interface ActiveVoice {
  osc: OscillatorNode;
  gain: GainNode;
}

export type LiveInputMode = 'off' | 'mic' | 'tab';
export type FftSourceKind = 'live-mic' | 'live-tab' | 'web-audio' | 'none';
export type StemSplitMode = 'full' | 'karaoke' | 'vocals' | 'bass';

class SonaraAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private stepTimer: number | null = null;
  private previewAudio: HTMLAudioElement | null = null;
  private corsPreviewAudio: HTMLAudioElement | null = null;
  private corsPreviewSource: MediaElementAudioSourceNode | null = null;
  private previewRoutedToWebAudio = false;
  private activePreviewEl: HTMLAudioElement | null = null;
  private inputStream: MediaStream | null = null;
  private inputSource: MediaStreamAudioSourceNode | null = null;
  private inputAnalyser: AnalyserNode | null = null;
  private liveInputMode: LiveInputMode = 'off';
  private activeVoices: ActiveVoice[] = [];
  private previewUrlCache = new Map<string, string | null>();
  private currentTrack: Track | null = null;
  private isPlaying = false;
  private playToken = 0;
  private volume = (() => {
    try {
      const saved = window.localStorage.getItem('sonara.volume');
      const parsed = saved !== null ? Number(saved) : NaN;
      return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : 0.78;
    } catch {
      return 0.78;
    }
  })();
  private muted = (() => {
    try {
      return window.localStorage.getItem('sonara.muted') === 'true';
    } catch {
      return false;
    }
  })();
  private eqGains: number[] = Array(10).fill(0);
  private stemMode: StemSplitMode = 'full';
  private playbackRate = 1.0;
  private stemDryGain: GainNode | null = null;
  private stemWetGain: GainNode | null = null;
  private stemGainL: GainNode | null = null;
  private stemGainR: GainNode | null = null;
  private stemHighpass: BiquadFilterNode | null = null;
  private stemLowpass: BiquadFilterNode | null = null;
  private stepIndex = 0;
  private playbackKind: 'preview' | 'synth' | 'idle' = 'idle';
  private previewBuffering = false;
  private onPlaybackKindChange?: (kind: 'preview' | 'synth' | 'idle') => void;
  private liveInputListeners = new Set<(mode: LiveInputMode) => void>();

  public setPlaybackKindListener(cb: (kind: 'preview' | 'synth' | 'idle') => void) {
    this.onPlaybackKindChange = cb;
  }

  public subscribeLiveInput(cb: (mode: LiveInputMode) => void): () => void {
    this.liveInputListeners.add(cb);
    return () => {
      this.liveInputListeners.delete(cb);
    };
  }

  private emitLiveInput(mode: LiveInputMode) {
    this.liveInputMode = mode;
    for (const cb of this.liveInputListeners) {
      cb(mode);
    }
  }

  public getLiveInputMode(): LiveInputMode {
    return this.liveInputMode;
  }

  public getFftSource(): FftSourceKind {
    if (this.inputAnalyser && this.liveInputMode === 'mic') return 'live-mic';
    if (this.inputAnalyser && this.liveInputMode === 'tab') return 'live-tab';
    if (
      this.analyser &&
      this.isPlaying &&
      this.ctx?.state === 'running' &&
      (this.playbackKind === 'synth' || this.previewRoutedToWebAudio)
    ) {
      return 'web-audio';
    }
    return 'none';
  }

  public async enableLiveInput(mode: 'mic' | 'tab'): Promise<{ ok: boolean; error?: string }> {
    if (typeof window === 'undefined' || !navigator.mediaDevices) {
      return { ok: false, error: 'Live audio capture is not supported in this browser.' };
    }
    this.disableLiveInput();

    try {
      let stream: MediaStream;
      if (mode === 'tab') {
        if (typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
          return {
            ok: false,
            error: 'Tab audio capture is unavailable here — try Live Mic FFT instead.',
          };
        }
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          } as MediaTrackConstraints,
        });
        // Stop unneeded video track immediately; keep audio track for pure FFT analysis
        for (const vTrack of stream.getVideoTracks()) {
          vTrack.stop();
          stream.removeTrack(vTrack);
        }
        if (stream.getAudioTracks().length === 0) {
          return {
            ok: false,
            error: 'No audio track was shared. Enable "Share tab audio" in the browser picker, or use Live Mic FFT.',
          };
        }
      } else {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
          video: false,
        });
      }

      const ctx = this.ensureContext();
      if (!ctx) {
        for (const t of stream.getTracks()) t.stop();
        return { ok: false, error: 'Web Audio context could not be initialized.' };
      }
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.78;

      // Connect ONLY to the analyser (never to destination) to prevent any audio feedback
      const source = ctx.createMediaStreamSource(stream);
      source.connect(analyser);

      this.inputStream = stream;
      this.inputSource = source;
      this.inputAnalyser = analyser;

      // Auto-cleanup if the user stops sharing from browser chrome
      stream.getAudioTracks().forEach((audioTrack) => {
        audioTrack.addEventListener('ended', () => {
          this.disableLiveInput();
        });
      });

      this.emitLiveInput(mode);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Permission denied';
      if (/NotAllowed|Permission|denied|disallowed/i.test(msg)) {
        return {
          ok: false,
          error:
            mode === 'tab'
              ? 'Browser blocked tab capture inside this frame. Try Live Mic FFT or open the app in a standalone tab.'
              : 'Microphone permission was denied. Allow microphone access to react to speaker audio.',
        };
      }
      return { ok: false, error: msg };
    }
  }

  public disableLiveInput() {
    try {
      this.inputSource?.disconnect();
    } catch {
      // ignore
    }
    if (this.inputStream) {
      for (const track of this.inputStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
    }
    this.inputStream = null;
    this.inputSource = null;
    this.inputAnalyser = null;
    if (this.liveInputMode !== 'off') {
      this.emitLiveInput('off');
    }
  }

  public getPlaybackSnapshot(): {
    kind: 'preview' | 'synth' | 'idle';
    isBuffering: boolean;
    currentTimeSec: number | null;
    durationSec: number | null;
  } {
    const activeEl = this.activePreviewEl || this.previewAudio;
    if (this.playbackKind === 'preview' && activeEl) {
      const ready = activeEl.readyState >= 2 && !activeEl.paused;
      const dur =
        Number.isFinite(activeEl.duration) && activeEl.duration > 0
          ? activeEl.duration
          : null;
      return {
        kind: 'preview',
        isBuffering: this.previewBuffering || !ready,
        currentTimeSec: ready ? activeEl.currentTime : null,
        durationSec: dur,
      };
    }
    return {
      kind: this.playbackKind,
      isBuffering: this.previewBuffering,
      currentTimeSec: null,
      durationSec: null,
    };
  }

  private setKind(kind: 'preview' | 'synth' | 'idle') {
    this.playbackKind = kind;
    this.onPlaybackKindChange?.(kind);
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume * 0.24;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.8;

      this.filters = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = this.ctx!.createBiquadFilter();
        filter.type =
          idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.1;
        filter.gain.value = this.eqGains[idx] ?? 0;
        return filter;
      });

      for (let i = 0; i < this.filters.length - 1; i++) {
        this.filters[i].connect(this.filters[i + 1]);
      }

      // Live Stem Splitter Stage (Dry stereo vs. Mid/Side processed path)
      const eqTail = this.filters[this.filters.length - 1];
      this.stemDryGain = this.ctx.createGain();
      this.stemWetGain = this.ctx.createGain();

      const splitter = this.ctx.createChannelSplitter(2);
      this.stemGainL = this.ctx.createGain();
      this.stemGainR = this.ctx.createGain();
      const sumNode = this.ctx.createGain();

      this.stemHighpass = this.ctx.createBiquadFilter();
      this.stemHighpass.type = 'highpass';
      this.stemHighpass.frequency.value = 20;

      this.stemLowpass = this.ctx.createBiquadFilter();
      this.stemLowpass.type = 'lowpass';
      this.stemLowpass.frequency.value = 20000;

      // Dry path
      eqTail.connect(this.stemDryGain);
      this.stemDryGain.connect(this.masterGain);

      // Wet Mid/Side stem path
      eqTail.connect(splitter);
      splitter.connect(this.stemGainL, 0);
      splitter.connect(this.stemGainR, 1);
      this.stemGainL.connect(sumNode);
      this.stemGainR.connect(sumNode);
      sumNode.connect(this.stemHighpass);
      this.stemHighpass.connect(this.stemLowpass);
      this.stemLowpass.connect(this.stemWetGain);
      this.stemWetGain.connect(this.masterGain);

      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.applyStemRouting();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private stopActiveVoices() {
    if (!this.ctx) {
      this.activeVoices = [];
      return;
    }
    const now = this.ctx.currentTime;
    for (const voice of this.activeVoices) {
      try {
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setTargetAtTime(0.0001, now, 0.025);
        voice.osc.stop(now + 0.08);
      } catch {
        // Ignore already-stopped oscillators
      }
    }
    this.activeVoices = [];
  }

  private ensurePreviewElement(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (!this.previewAudio) {
      this.previewAudio = new Audio();
      this.previewAudio.preload = 'auto';
      this.previewAudio.loop = true;
    }
    return this.previewAudio;
  }

  private ensureCorsPreviewElement(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    const ctx = this.ensureContext();
    if (!ctx || !this.filters[0]) return null;
    if (!this.corsPreviewAudio) {
      const el = new Audio();
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.loop = true;
      try {
        const src = ctx.createMediaElementSource(el);
        src.connect(this.filters[0]);
        this.corsPreviewAudio = el;
        this.corsPreviewSource = src;
      } catch {
        return null;
      }
    }
    return this.corsPreviewAudio;
  }

  private stopPreviewAudio() {
    this.previewBuffering = false;
    this.previewRoutedToWebAudio = false;
    this.activePreviewEl = null;
    for (const el of [this.previewAudio, this.corsPreviewAudio]) {
      if (!el) continue;
      el.pause();
      el.removeAttribute('src');
      try {
        el.load();
      } catch {
        // Ignore load reset error
      }
    }
  }

  private async resolvePreviewUrl(track: Track): Promise<string | null> {
    if (track.previewUrl && track.previewUrl.startsWith('https://')) {
      return track.previewUrl;
    }
    if (track.source !== 'spotify') {
      return null;
    }
    if (this.previewUrlCache.has(track.id)) {
      return this.previewUrlCache.get(track.id) ?? null;
    }

    try {
      const params = new URLSearchParams({
        track: track.title,
        artist: track.artist,
      });
      const res = await fetch(`/api/audio/preview?${params.toString()}`);
      if (!res.ok) {
        this.previewUrlCache.set(track.id, null);
        return null;
      }
      const data = (await res.json()) as { previewUrl?: string | null };
      const url =
        typeof data.previewUrl === 'string' && data.previewUrl.startsWith('https://')
          ? data.previewUrl
          : null;
      this.previewUrlCache.set(track.id, url);
      return url;
    } catch {
      return null;
    }
  }

  private startHtmlPreview(
    url: string,
    track: Track,
    token: number,
    startOffsetSec = 0,
    preferWebAudio = true,
  ) {
    if (token !== this.playToken || !this.isPlaying) return;
    const corsEl = preferWebAudio ? this.ensureCorsPreviewElement() : null;
    const audio = corsEl || this.ensurePreviewElement();
    if (!audio) return;

    const usingWebAudio = Boolean(corsEl && audio === corsEl);
    this.stopScheduler();
    this.stopActiveVoices();

    // Pause the inactive preview element so two elements never overlap
    const otherEl = usingWebAudio ? this.previewAudio : this.corsPreviewAudio;
    if (otherEl) {
      otherEl.pause();
    }

    this.activePreviewEl = audio;
    this.previewRoutedToWebAudio = usingWebAudio;
    this.previewBuffering = true;

    audio.pause();
    audio.src = url;
    // When routed into Web Audio, masterGain controls volume (at full gain 1.0 for preview)
    audio.volume = usingWebAudio ? 1 : this.muted ? 0 : this.volume;
    if (usingWebAudio && this.masterGain && this.ctx) {
      const target = this.muted ? 0 : this.volume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    }

    audio.loop = true;
    audio.playbackRate = this.playbackRate;
    audio.preservesPitch = false;
    audio.load();

    audio.addEventListener(
      'playing',
      () => {
        if (token === this.playToken) {
          this.previewBuffering = false;
        }
      },
      { once: true },
    );

    if (startOffsetSec > 0 && Number.isFinite(startOffsetSec)) {
      audio.addEventListener(
        'loadedmetadata',
        () => {
          if (token === this.playToken && audio.duration && Number.isFinite(audio.duration)) {
            audio.currentTime = startOffsetSec % audio.duration;
          }
        },
        { once: true },
      );
    }

    this.setKind('preview');

    audio
      .play()
      .then(() => {
        if (token === this.playToken) {
          this.previewBuffering = false;
        }
      })
      .catch(() => {
        if (token !== this.playToken || !this.isPlaying || this.currentTrack?.id !== track.id) {
          return;
        }
        // If CORS Web Audio route failed, immediately retry on plain HTMLAudioElement
        if (usingWebAudio) {
          this.previewRoutedToWebAudio = false;
          this.startHtmlPreview(url, track, token, startOffsetSec, false);
          return;
        }
        this.previewBuffering = false;
        this.stopPreviewAudio();
        this.startSynthLoop(track, token);
      });
  }

  public play(track: Track, startOffsetSec = 0) {
    const isSameTrack = this.currentTrack?.id === track.id;
    const activeEl = this.activePreviewEl || this.previewAudio;

    // Resume existing preview element in-place when unpausing the same track
    if (
      isSameTrack &&
      !this.isPlaying &&
      activeEl &&
      activeEl.src &&
      startOffsetSec === 0
    ) {
      this.isPlaying = true;
      this.previewBuffering = false;
      if (this.previewRoutedToWebAudio && this.ctx?.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      activeEl.volume = this.previewRoutedToWebAudio ? 1 : this.muted ? 0 : this.volume;
      activeEl.play().catch(() => {});
      this.setKind('preview');
      return;
    }

    const token = ++this.playToken;
    this.currentTrack = track;
    this.isPlaying = true;
    this.stepIndex = 0;

    // Immediately stop all previous audio before starting the newly selected song
    this.stopScheduler();
    this.stopActiveVoices();
    this.stopPreviewAudio();

    // Direct official preview URL if already present on track
    if (track.previewUrl && track.previewUrl.startsWith('https://')) {
      this.startHtmlPreview(track.previewUrl, track, token, startOffsetSec);
      return;
    }

    // For Spotify catalog tracks without preview_url, unlock the audio element synchronously
    // on the user gesture and resolve official 30s preview audio for this exact song
    if (track.source === 'spotify') {
      this.previewBuffering = true;
      this.setKind('preview');
      this.ensurePreviewElement();
      this.resolvePreviewUrl(track).then((resolvedUrl) => {
        if (token !== this.playToken || !this.isPlaying) return;
        if (resolvedUrl) {
          this.startHtmlPreview(resolvedUrl, track, token, startOffsetSec);
        } else {
          this.previewBuffering = false;
          this.startSynthLoop(track, token);
        }
      });
      return;
    }

    // SONARA built-in original studio tracks use their unique Web Audio synth arrangement
    this.startSynthLoop(track, token);
  }

  private startSynthLoop(track: Track, token: number) {
    if (token !== this.playToken || !this.isPlaying) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.previewRoutedToWebAudio = false;
    if (this.masterGain) {
      const target = this.muted ? 0 : this.volume * 0.24;
      this.masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.04);
    }
    this.previewBuffering = false;
    this.setKind('synth');
    this.triggerChord();

    const bpm = track.synth?.bpm ?? track.bpm ?? 108;
    const barMs = Math.max(700, Math.round((60 / bpm) * 4 * 1000));
    this.stepTimer = window.setInterval(() => {
      if (this.isPlaying && token === this.playToken) {
        this.triggerChord();
      }
    }, barMs);
  }

  public seek(sec: number) {
    const el = this.activePreviewEl || this.previewAudio;
    if (el && Number.isFinite(el.duration) && el.duration > 0) {
      const clamped = Math.max(0, Math.min(el.duration - 0.1, sec % el.duration));
      try {
        el.currentTime = clamped;
      } catch {
        // Ignore seek before metadata loaded
      }
    }
  }

  public pause() {
    this.isPlaying = false;
    this.previewBuffering = false;
    this.playToken += 1;
    this.stopScheduler();
    this.stopActiveVoices();
    if (this.previewAudio) {
      this.previewAudio.pause();
    }
    if (this.corsPreviewAudio) {
      this.corsPreviewAudio.pause();
    }
  }

  public stopAll() {
    this.isPlaying = false;
    this.previewBuffering = false;
    this.playToken += 1;
    this.stopScheduler();
    this.stopActiveVoices();
    this.stopPreviewAudio();
    this.setKind('idle');
  }

  public setVolume(vol: number, muted = false) {
    this.volume = Math.max(0, Math.min(1, vol));
    this.muted = muted;
    if (this.previewAudio) {
      this.previewAudio.volume = muted ? 0 : this.volume;
    }
    if (this.masterGain && this.ctx) {
      const scale = this.previewRoutedToWebAudio ? 1 : 0.24;
      const target = muted ? 0 : this.volume * scale;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    }
  }


  public setEqBands(bands: number[]) {
    this.eqGains = bands.slice(0, 10);
    if (!this.ctx) return;
    this.filters.forEach((filter, idx) => {
      const val = this.eqGains[idx] ?? 0;
      filter.gain.setTargetAtTime(val, this.ctx!.currentTime, 0.04);
    });
  }

  private applyStemRouting() {
    if (
      !this.ctx ||
      !this.stemDryGain ||
      !this.stemWetGain ||
      !this.stemGainL ||
      !this.stemGainR ||
      !this.stemHighpass ||
      !this.stemLowpass
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const tc = 0.035;

    if (this.stemMode === 'full') {
      this.stemDryGain.gain.setTargetAtTime(1, now, tc);
      this.stemWetGain.gain.setTargetAtTime(0, now, tc);
      return;
    }

    this.stemDryGain.gain.setTargetAtTime(0, now, tc);
    this.stemWetGain.gain.setTargetAtTime(1, now, tc);

    if (this.stemMode === 'karaoke') {
      // L - R cancels center-panned vocals, kick, and bass
      this.stemGainL.gain.setTargetAtTime(1.15, now, tc);
      this.stemGainR.gain.setTargetAtTime(-1.15, now, tc);
      this.stemHighpass.frequency.setTargetAtTime(90, now, tc);
      this.stemLowpass.frequency.setTargetAtTime(18000, now, tc);
    } else if (this.stemMode === 'vocals') {
      // L + R center sum + vocal presence bandpass
      this.stemGainL.gain.setTargetAtTime(0.65, now, tc);
      this.stemGainR.gain.setTargetAtTime(0.65, now, tc);
      this.stemHighpass.frequency.setTargetAtTime(240, now, tc);
      this.stemLowpass.frequency.setTargetAtTime(4200, now, tc);
    } else if (this.stemMode === 'bass') {
      // L + R mono sum + 180 Hz sub-bass lowpass
      this.stemGainL.gain.setTargetAtTime(0.75, now, tc);
      this.stemGainR.gain.setTargetAtTime(0.75, now, tc);
      this.stemHighpass.frequency.setTargetAtTime(20, now, tc);
      this.stemLowpass.frequency.setTargetAtTime(180, now, tc);
    }
  }

  public setStemMode(mode: StemSplitMode) {
    this.stemMode = mode;
    if (this.isPlaying && !this.ctx) {
      this.ensureContext();
    }
    this.applyStemRouting();
  }

  public getStemMode(): StemSplitMode {
    return this.stemMode;
  }

  public setPlaybackRate(rate: number) {
    this.playbackRate = Math.max(0.7, Math.min(1.3, rate));
    for (const el of [this.previewAudio, this.corsPreviewAudio]) {
      if (!el) continue;
      el.playbackRate = this.playbackRate;
      el.preservesPitch = false;
    }
  }

  public getPlaybackRate(): number {
    return this.playbackRate;
  }

  public getFrequencyData(target: Uint8Array): boolean {
    if (this.inputAnalyser && this.liveInputMode !== 'off') {
      this.inputAnalyser.getByteFrequencyData(target as Uint8Array<ArrayBuffer>);
      return true;
    }
    if (!this.analyser || !this.isPlaying) return false;
    if (this.playbackKind !== 'synth' && !this.previewRoutedToWebAudio) return false;
    this.analyser.getByteFrequencyData(target as Uint8Array<ArrayBuffer>);
    return true;
  }

  public getTimeDomainData(target: Uint8Array): boolean {
    if (this.inputAnalyser && this.liveInputMode !== 'off') {
      this.inputAnalyser.getByteTimeDomainData(target as Uint8Array<ArrayBuffer>);
      return true;
    }
    if (!this.analyser || !this.isPlaying) return false;
    if (this.playbackKind !== 'synth' && !this.previewRoutedToWebAudio) return false;
    this.analyser.getByteTimeDomainData(target as Uint8Array<ArrayBuffer>);
    return true;
  }

  public isPipelineActive(): boolean {
    if (this.inputAnalyser && this.liveInputMode !== 'off') return true;
    return Boolean(
      this.ctx &&
        this.isPlaying &&
        this.ctx.state === 'running' &&
        (this.playbackKind === 'synth' || this.previewRoutedToWebAudio),
    );
  }

  private stopScheduler() {
    if (this.stepTimer !== null) {
      window.clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
  }

  private deriveUniqueSynth(track: Track) {
    if (track.synth) return track.synth;
    let hash = 0;
    for (let i = 0; i < track.id.length; i++) {
      hash = (hash * 31 + track.id.charCodeAt(i)) % 997;
    }
    const roots = [98, 110, 123.47, 130.81, 146.83, 164.81];
    const palettes = [
      [[0, 7, 12, 15], [5, 12, 17, 20], [3, 10, 15, 19], [7, 14, 19, 22]],
      [[0, 4, 7, 11], [9, 12, 16, 19], [5, 9, 12, 16], [7, 11, 14, 19]],
      [[0, 3, 7, 10], [8, 12, 15, 19], [3, 7, 10, 14], [10, 14, 17, 22]],
    ];
    const waveforms: OscillatorType[] = ['triangle', 'sine', 'sawtooth'];
    return {
      rootHz: roots[hash % roots.length],
      chordSemitones: palettes[hash % palettes.length],
      bpm: track.bpm || 100 + (hash % 28),
      waveform: waveforms[hash % waveforms.length],
      filterCutoffHz: 750 + (hash % 600),
    };
  }

  private triggerChord() {
    if (!this.ctx || !this.filters[0] || !this.currentTrack) return;
    const synth = this.deriveUniqueSynth(this.currentTrack);

    const chord = synth.chordSemitones[this.stepIndex % synth.chordSemitones.length];
    this.stepIndex += 1;

    const now = this.ctx.currentTime;
    const duration = Math.max(1.2, (60 / synth.bpm) * 4);

    const chordFilter = this.ctx.createBiquadFilter();
    chordFilter.type = 'lowpass';
    chordFilter.frequency.setValueAtTime(synth.filterCutoffHz * 0.65, now);
    chordFilter.frequency.exponentialRampToValueAtTime(
      synth.filterCutoffHz * 1.45,
      now + duration * 0.45,
    );
    chordFilter.frequency.exponentialRampToValueAtTime(synth.filterCutoffHz * 0.6, now + duration);
    chordFilter.connect(this.filters[0]);

    const createdVoices: ActiveVoice[] = [];
    chord.forEach((semi, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = idx === 0 ? 'sine' : synth.waveform;
      const freq = synth.rootHz * Math.pow(2, semi / 12);
      osc.frequency.setValueAtTime(freq, now);
      osc.detune.setValueAtTime((idx - 2) * 3.5, now);

      const peak = idx === 0 ? 0.3 : 0.14;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.14 + idx * 0.04);
      env.gain.exponentialRampToValueAtTime(0.0008, now + duration + 0.15);

      osc.connect(env);
      env.connect(chordFilter);

      osc.start(now);
      osc.stop(now + duration + 0.2);
      createdVoices.push({ osc, gain: env });
    });

    this.activeVoices = createdVoices;
  }
}

export const sonaraAudioEngine = new SonaraAudioEngine();
