import { SoundCue, SoundSetKey } from '../types/timeline';

export type { SoundSetKey };

export const SOUND_SET_STORAGE_KEY = 'myinat_sound_set';
export const CLASSIC_GAIN_SCALE = 0.85;
const VALID_SOUND_SETS: ReadonlySet<SoundSetKey> = new Set(['classic', 'taxon', 'zen']);

export type TaxonSoundGroup = 'aves' | 'insect' | 'flora' | 'arachnid' | 'vertebrate';

export function loadSavedSoundSet(): SoundSetKey {
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(SOUND_SET_STORAGE_KEY) as SoundSetKey | null;
      if (saved && VALID_SOUND_SETS.has(saved)) {
        return saved;
      }
    } catch {
      // Ignore unavailable localStorage
    }
  }
  return 'classic';
}

export function saveSoundSet(soundSet: SoundSetKey): void {
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SOUND_SET_STORAGE_KEY, soundSet);
    } catch {
      // Ignore unavailable localStorage
    }
  }
}

const INSECT_ORDER_KEYS = new Set([
  'insecta',
  'coleoptera',
  'lepidoptera',
  'hymenoptera',
  'diptera',
  'hemiptera',
  'odonata',
  'orthoptera',
  'neuroptera',
  'trichoptera',
  'mantodea',
  'phasmatodea',
]);

const FLORA_KEYS = new Set(['plantae', 'fungi', 'chromista', 'protozoa']);
const ARACHNID_MOLLUSCA_KEYS = new Set(['arachnida', 'araneae', 'mollusca']);

export function classifyTaxonSoundGroup(soundTaxonKey?: string): TaxonSoundGroup {
  const key = (soundTaxonKey || '').toLowerCase().trim();
  if (key === 'aves') return 'aves';
  if (INSECT_ORDER_KEYS.has(key)) return 'insect';
  if (FLORA_KEYS.has(key)) return 'flora';
  if (ARACHNID_MOLLUSCA_KEYS.has(key)) return 'arachnid';
  return 'vertebrate';
}

const ZEN_PENTATONIC_D_MINOR = [293.66, 349.23, 392.0, 440.0, 523.25, 587.33];

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private isMuted = false;
  private volume = 0.8;
  private soundSet: SoundSetKey = loadSavedSoundSet();

  private initContext() {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.isMuted ? 0 : this.volume, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  setMuted(muted: boolean) {
    this.isMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(muted ? 0 : this.volume, this.ctx.currentTime);
    }
  }

  getMuted(): boolean {
    return this.isMuted;
  }

  setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.isMuted) {
      this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
    }
  }

  getVolume(): number {
    return this.volume;
  }

  setSoundSet(soundSet: SoundSetKey) {
    if (!VALID_SOUND_SETS.has(soundSet)) return;
    this.soundSet = soundSet;
    saveSoundSet(soundSet);
  }

  getSoundSet(): SoundSetKey {
    return this.soundSet;
  }

  playCue(cue: SoundCue, soundSet?: SoundSetKey) {
    this.initContext();
    if (!this.ctx || !this.masterGain || this.isMuted) return;

    const t = this.ctx.currentTime;
    SoundEngine.renderCueIntoContext(this.ctx, this.masterGain, cue, t, soundSet ?? this.soundSet);
  }

  /**
   * Warm Marimba for Classic Highlight cues.
   */
  static renderWarmMarimba(
    ctx: BaseAudioContext,
    destination: AudioNode,
    startTime: number,
    gainAmount = 0.45
  ) {
    const notes = [
      { f: 349.23, delay: 0.0 },
      { f: 523.25, delay: 0.07 },
    ];
    for (const n of notes) {
      const t = startTime + n.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.f, t);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(900, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(gainAmount * 0.22, t + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(destination);

      osc.start(t);
      osc.stop(t + 0.35);
    }
  }

  /**
   * Harp Arpeggio for Classic Favorite (star) cues.
   */
  static renderHarpArpeggio(
    ctx: BaseAudioContext,
    destination: AudioNode,
    startTime: number,
    gainAmount = 0.25
  ) {
    const gliss = [
      { f: 587.33, delay: 0.0 },
      { f: 739.99, delay: 0.035 },
      { f: 880.0, delay: 0.07 },
      { f: 1174.66, delay: 0.105 },
    ];
    for (const g of gliss) {
      const t = startTime + g.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(g.f, t);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1800, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(gainAmount * 0.14, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(destination);

      osc.start(t);
      osc.stop(t + 0.3);
    }
  }

  private static noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();

  private static getOrCreateNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
    const cached = SoundEngine.noiseBufferCache.get(ctx);
    if (cached) return cached;

    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * 0.6));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    SoundEngine.noiseBufferCache.set(ctx, buffer);
    return buffer;
  }

  private static renderWhoosh(
    ctx: BaseAudioContext,
    destination: AudioNode,
    startTime: number,
    gainAmount: number,
    q = 3.0,
    freqStart = 250,
    freqPeak = 1200,
    freqEnd = 300
  ) {
    const buffer = SoundEngine.getOrCreateNoiseBuffer(ctx);

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freqStart, startTime);
    filter.frequency.exponentialRampToValueAtTime(freqPeak, startTime + 0.3);
    filter.frequency.exponentialRampToValueAtTime(freqEnd, startTime + 0.6);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(gainAmount, startTime + 0.3);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.6);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(destination);

    noise.start(startTime);
    noise.stop(startTime + 0.65);
  }

  private static renderTaxonCue(
    ctx: BaseAudioContext,
    destination: AudioNode,
    cue: SoundCue,
    startTime: number,
    gainAmount: number
  ) {
    const taxonKey = (cue.soundTaxonKey || '').toLowerCase();
    const group = classifyTaxonSoundGroup(taxonKey);

    if (cue.type === 'whoosh') {
      SoundEngine.renderWhoosh(ctx, destination, startTime, gainAmount * 0.85, 2.5, 220, 1050, 260);
      return;
    }

    if (cue.type === 'star') {
      const shimmer = [880, 1174.66, 1567.98];
      shimmer.forEach((f, idx) => {
        const t = startTime + idx * 0.03;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(gainAmount * 0.28, t + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
        osc.connect(gain);
        gain.connect(destination);
        osc.start(t);
        osc.stop(t + 0.3);
      });
      return;
    }

    if (cue.type === 'bubble') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(420, startTime);
      osc.frequency.exponentialRampToValueAtTime(640, startTime + 0.09);
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(gainAmount * 0.82, startTime + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.12);
      osc.connect(gain);
      gain.connect(destination);
      osc.start(startTime);
      osc.stop(startTime + 0.13);
      return;
    }

    const isHighlight = cue.type === 'highlight';

    if (group === 'aves') {
      // High airy dual-harmonic bird flute chirp (1320-1860 Hz)
      const baseFreq = cue.pitchFrequency
        ? Math.max(1320, Math.min(1620, cue.pitchFrequency * 2.4))
        : 1440;
      const notes = isHighlight ? [baseFreq, Math.min(1760, baseFreq * 1.18)] : [baseFreq];
      notes.forEach((f, idx) => {
        const t = startTime + idx * 0.075;
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gain = ctx.createGain();
        const filter = ctx.createBiquadFilter();

        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(f, t);
        osc1.frequency.exponentialRampToValueAtTime(Math.min(1860, f * 1.22), t + 0.06);

        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(f * 1.5, t);
        osc2.frequency.exponentialRampToValueAtTime(Math.min(2790, f * 1.5 * 1.18), t + 0.06);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(3200, t);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(gainAmount * (isHighlight ? 0.38 : 0.48), t + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + (isHighlight ? 0.28 : 0.16));

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(gain);
        gain.connect(destination);

        osc1.start(t);
        osc2.start(t);
        osc1.stop(t + 0.3);
        osc2.stop(t + 0.3);
      });
      return;
    }

    if (group === 'insect') {
      // Crisp chitinous/cricket pulse (980-1560 Hz bandpass + ping; softer flutter for lepidoptera/odonata)
      const isFlutter = taxonKey === 'lepidoptera' || taxonKey === 'odonata';
      const baseFreq = isFlutter ? 1080 : 1320;
      const pulses = isHighlight ? [0, 0.055, 0.11] : [0];
      pulses.forEach((delay, idx) => {
        const t = startTime + delay;
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc.type = isFlutter ? 'sine' : 'triangle';
        const f = Math.min(1560, Math.max(980, baseFreq + idx * 110));
        osc.frequency.setValueAtTime(f, t);
        osc.frequency.exponentialRampToValueAtTime(f * (isFlutter ? 1.08 : 0.85), t + 0.07);

        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(f, t);
        filter.Q.setValueAtTime(isFlutter ? 2.2 : 4.5, t);

        const attack = isFlutter ? 0.015 : 0.003;
        const decay = isFlutter ? 0.16 : 0.09;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(gainAmount * (isHighlight ? 0.62 : 0.85), t + attack);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(destination);

        osc.start(t);
        osc.stop(t + decay + 0.02);
      });
      return;
    }

    if (group === 'flora') {
      // Warm organic wooden marimba / kalimba strike (260-440 Hz)
      const freqs = isHighlight ? [293.66, 349.23, 440.0] : [349.23];
      freqs.forEach((f, idx) => {
        const t = startTime + idx * 0.055;
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(f, t);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(880, t);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(gainAmount * (isHighlight ? 0.50 : 0.85), t + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + (isHighlight ? 0.34 : 0.22));

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(destination);

        osc.start(t);
        osc.stop(t + 0.36);
      });
      return;
    }

    if (group === 'arachnid') {
      // Plucked silk string / glassy droplet (660-990 Hz)
      const freqs = isHighlight ? [660, 825, 990] : [784];
      freqs.forEach((f, idx) => {
        const t = startTime + idx * 0.045;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);
        osc.frequency.exponentialRampToValueAtTime(f * 0.96, t + 0.14);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(gainAmount * (isHighlight ? 0.48 : 0.78), t + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + (isHighlight ? 0.28 : 0.16));

        osc.connect(gain);
        gain.connect(destination);

        osc.start(t);
        osc.stop(t + 0.3);
      });
      return;
    }

    // Vertebrates / Animalia: deep earthy resonance (185-330 Hz)
    const isAmphibia = taxonKey === 'amphibia';
    const isFish = taxonKey === 'actinopterygii';
    const baseFreq = isFish ? 260 : isAmphibia ? 220 : 196;
    const notes = isHighlight
      ? [baseFreq, baseFreq * 1.25, baseFreq * 1.5]
      : isAmphibia
      ? [baseFreq, baseFreq * 1.12]
      : [baseFreq];

    notes.forEach((f, idx) => {
      const t = startTime + idx * (isHighlight ? 0.065 : 0.075);
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      if (isFish) {
        osc.frequency.exponentialRampToValueAtTime(f * 1.18, t + 0.11);
      }

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(640, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(gainAmount * (isHighlight ? 0.55 : 0.92), t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + (isHighlight ? 0.38 : 0.22));

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(destination);

      osc.start(t);
      osc.stop(t + 0.4);
    });
  }

  private static renderZenCue(
    ctx: BaseAudioContext,
    destination: AudioNode,
    cue: SoundCue,
    startTime: number,
    gainAmount: number
  ) {
    if (cue.type === 'whoosh') {
      SoundEngine.renderWhoosh(ctx, destination, startTime, gainAmount * 0.95, 1.8, 180, 620, 210);
      return;
    }

    if (cue.type === 'highlight') {
      // Mellow singing bowl / temple bell harmonics with 12ms soft attack
      const freqs = [293.66, 587.33, 440.0];
      freqs.forEach((f, idx) => {
        const t = startTime + idx * 0.025;
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(920, t);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(gainAmount * 0.42, t + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(destination);

        osc.start(t);
        osc.stop(t + 0.68);
      });
      return;
    }

    if (cue.type === 'star') {
      // Crystal water droplet (880 -> 680 Hz)
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, startTime);
      osc.frequency.exponentialRampToValueAtTime(680, startTime + 0.06);

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(gainAmount * 0.62, startTime + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.3);

      osc.connect(gain);
      gain.connect(destination);

      osc.start(startTime);
      osc.stop(startTime + 0.32);
      return;
    }

    if (cue.type === 'bubble') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, startTime);
      osc.frequency.exponentialRampToValueAtTime(390, startTime + 0.08);
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(gainAmount * 0.82, startTime + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.2);
      osc.connect(gain);
      gain.connect(destination);
      osc.start(startTime);
      osc.stop(startTime + 0.22);
      return;
    }

    // Pop: calm bamboo strike in D-minor pentatonic with softened 12ms attack
    const rawFreq = cue.pitchFrequency || 440;
    const idx = Math.abs(Math.round(rawFreq)) % ZEN_PENTATONIC_D_MINOR.length;
    const baseFreq = ZEN_PENTATONIC_D_MINOR[idx];

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(baseFreq, startTime);
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(baseFreq * 1.68, startTime);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(baseFreq * 1.35, startTime);
    filter.Q.setValueAtTime(1.8, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainAmount * 0.82, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.24);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(destination);

    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + 0.26);
    osc2.stop(startTime + 0.26);
  }

  /**
   * Static synthesizer for rendering individual sound cues.
   * Works identically in live AudioContext and OfflineAudioContext for MP4 export.
   */
  static renderCueIntoContext(
    ctx: BaseAudioContext,
    destination: AudioNode,
    cue: SoundCue,
    startTime: number,
    soundSet: SoundSetKey = 'classic'
  ) {
    const gainAmount = cue.gain ?? 0.3;

    if (soundSet === 'taxon') {
      SoundEngine.renderTaxonCue(ctx, destination, cue, startTime, gainAmount);
      return;
    }

    if (soundSet === 'zen') {
      SoundEngine.renderZenCue(ctx, destination, cue, startTime, gainAmount);
      return;
    }

    // Classic sound set (15% quieter overall loudness)
    const classicGain = gainAmount * CLASSIC_GAIN_SCALE;
    if (cue.type === 'pop') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      const freq = cue.pitchFrequency || 440;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * 1.25, startTime);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.75, startTime + 0.12);

      gain.gain.setValueAtTime(classicGain, startTime);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.12);

      osc.connect(gain);
      gain.connect(destination);

      osc.start(startTime);
      osc.stop(startTime + 0.13);
    } else if (cue.type === 'star') {
      SoundEngine.renderHarpArpeggio(ctx, destination, startTime, classicGain);
    } else if (cue.type === 'bubble') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(320, startTime);
      osc.frequency.exponentialRampToValueAtTime(560, startTime + 0.09);

      gain.gain.setValueAtTime(classicGain, startTime);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.1);

      osc.connect(gain);
      gain.connect(destination);

      osc.start(startTime);
      osc.stop(startTime + 0.11);
    } else if (cue.type === 'highlight') {
      SoundEngine.renderWarmMarimba(ctx, destination, startTime, classicGain);
    } else if (cue.type === 'whoosh') {
      SoundEngine.renderWhoosh(ctx, destination, startTime, classicGain);
    }
  }

  /**
   * Renders a bounded time window `[segmentStartSec, segmentStartSec + segmentDurationSec]`
   * with up to 1.0 s lookback tail so multi-minute MP4 exports never allocate huge OfflineAudioContexts.
   */
  static async renderOfflineAudioSegment(
    cues: SoundCue[],
    segmentStartSec: number,
    segmentDurationSec: number,
    soundSet: SoundSetKey = 'classic'
  ): Promise<AudioBuffer> {
    const sampleRate = 44100;
    const lookbackSec = Math.min(Math.max(0, segmentStartSec), 1.0);
    const renderStart = segmentStartSec - lookbackSec;
    const renderEnd = segmentStartSec + segmentDurationSec;
    const renderFrames = Math.max(1, Math.ceil((renderEnd - renderStart) * sampleRate));
    const offlineCtx = new OfflineAudioContext(2, renderFrames, sampleRate);

    for (const cue of cues) {
      if (cue.t >= renderStart - 0.1 && cue.t < renderEnd) {
        const localT = cue.t - renderStart;
        if (localT >= 0) {
          SoundEngine.renderCueIntoContext(
            offlineCtx,
            offlineCtx.destination,
            cue,
            localT,
            soundSet
          );
        }
      }
    }

    const rendered = await offlineCtx.startRendering();
    if (lookbackSec <= 0) {
      return rendered;
    }

    const lookbackFrames = Math.round(lookbackSec * sampleRate);
    const outputFrames = Math.max(1, Math.ceil(segmentDurationSec * sampleRate));
    const sliced = offlineCtx.createBuffer(2, outputFrames, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const src = rendered.getChannelData(ch);
      const dst = sliced.getChannelData(ch);
      const avail = Math.max(0, Math.min(outputFrames, src.length - lookbackFrames));
      if (avail > 0) {
        dst.set(src.subarray(lookbackFrames, lookbackFrames + avail), 0);
      }
    }

    return sliced;
  }

  /**
   * Renders complete offline audio buffer for MP4 export.
   */
  static async renderOfflineAudio(
    cues: SoundCue[],
    durationSeconds: number,
    soundSet: SoundSetKey = 'classic'
  ): Promise<AudioBuffer> {
    const sampleRate = 44100;
    const totalFrames = Math.max(1, Math.ceil(sampleRate * durationSeconds));
    const offlineCtx = new OfflineAudioContext(2, totalFrames, sampleRate);

    for (const cue of cues) {
      if (cue.t >= 0 && cue.t < durationSeconds) {
        SoundEngine.renderCueIntoContext(offlineCtx, offlineCtx.destination, cue, cue.t, soundSet);
      }
    }

    return await offlineCtx.startRendering();
  }
}

export const globalSoundEngine = new SoundEngine();
