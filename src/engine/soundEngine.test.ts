import { describe, it, expect, beforeEach } from 'vitest';
import {
  SoundEngine,
  SOUND_SET_STORAGE_KEY,
  CLASSIC_GAIN_SCALE,
  classifyTaxonSoundGroup,
} from './soundEngine';
import { SoundCue, SoundSetKey } from '../types/timeline';

function createMockAudioContext() {
  const createdOscillators: { type: string; frequencies: number[] }[] = [];
  const createdFilters: { type: string; frequencies: number[]; qValues: number[] }[] = [];
  const createdGains: { ramps: string[] }[] = [];
  const bufferSources: number[] = [];

  const mockParam = (arr: number[], label?: string, ramps?: string[]) => ({
    value: 0,
    setValueAtTime: (val: number) => {
      arr.push(val);
      if (label && ramps) ramps.push(`set:${val}`);
    },
    linearRampToValueAtTime: (val: number) => {
      arr.push(val);
      if (label && ramps) ramps.push(`lin:${val}`);
    },
    exponentialRampToValueAtTime: (val: number) => {
      arr.push(val);
      if (label && ramps) ramps.push(`exp:${val}`);
    },
  });

  const ctx = {
    sampleRate: 44100,
    currentTime: 0,
    createOscillator: () => {
      const oscRecord = { type: 'sine', frequencies: [] as number[] };
      createdOscillators.push(oscRecord);
      return {
        get type() {
          return oscRecord.type;
        },
        set type(v: string) {
          oscRecord.type = v;
        },
        frequency: mockParam(oscRecord.frequencies),
        connect: () => {},
        start: () => {},
        stop: () => {},
      };
    },
    createBiquadFilter: () => {
      const filterRecord = {
        type: 'lowpass',
        frequencies: [] as number[],
        qValues: [] as number[],
      };
      createdFilters.push(filterRecord);
      return {
        get type() {
          return filterRecord.type;
        },
        set type(v: string) {
          filterRecord.type = v;
        },
        frequency: mockParam(filterRecord.frequencies),
        Q: mockParam(filterRecord.qValues),
        connect: () => {},
      };
    },
    createGain: () => {
      const gainRecord = { ramps: [] as string[] };
      createdGains.push(gainRecord);
      return {
        gain: mockParam([], 'gain', gainRecord.ramps),
        connect: () => {},
      };
    },
    createBuffer: (channels: number, length: number) => ({
      numberOfChannels: channels,
      length,
      getChannelData: () => new Float32Array(length),
    }),
    createBufferSource: () => ({
      buffer: null as unknown,
      connect: () => {},
      start: (t: number) => bufferSources.push(t),
      stop: () => {},
    }),
  } as unknown as BaseAudioContext;

  const destination = {} as AudioNode;

  return { ctx, destination, createdOscillators, createdFilters, createdGains, bufferSources };
}

describe('SoundEngine sound sets', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: globalThis.window || {},
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
      writable: true,
      configurable: true,
    });
  });

  it('persists and restores soundSet in localStorage under myinat_sound_set', () => {
    const engine = new SoundEngine();
    expect(engine.getSoundSet()).toBe('classic');

    engine.setSoundSet('taxon');
    expect(engine.getSoundSet()).toBe('taxon');
    expect(localStorage.getItem(SOUND_SET_STORAGE_KEY)).toBe('taxon');

    const engine2 = new SoundEngine();
    expect(engine2.getSoundSet()).toBe('taxon');

    engine2.setSoundSet('zen');
    expect(localStorage.getItem(SOUND_SET_STORAGE_KEY)).toBe('zen');
  });

  it('classifies taxon sound keys into distinct organism groups', () => {
    expect(classifyTaxonSoundGroup('aves')).toBe('aves');
    expect(classifyTaxonSoundGroup('hymenoptera')).toBe('insect');
    expect(classifyTaxonSoundGroup('Insecta')).toBe('insect');
    expect(classifyTaxonSoundGroup('plantae')).toBe('flora');
    expect(classifyTaxonSoundGroup('fungi')).toBe('flora');
    expect(classifyTaxonSoundGroup('arachnida')).toBe('arachnid');
    expect(classifyTaxonSoundGroup('mollusca')).toBe('arachnid');
    expect(classifyTaxonSoundGroup('mammalia')).toBe('vertebrate');
    expect(classifyTaxonSoundGroup('amphibia')).toBe('vertebrate');
  });

  it('renders distinct synthesis profiles for classic, taxon, and zen sound sets across all cue types', () => {
    const sets: SoundSetKey[] = ['classic', 'taxon', 'zen'];
    const cueTypes: SoundCue[] = [
      { t: 0, type: 'pop', pitchFrequency: 440, gain: 0.35, soundTaxonKey: 'aves' },
      { t: 0.2, type: 'pop', pitchFrequency: 440, gain: 0.35, soundTaxonKey: 'hymenoptera' },
      { t: 0.4, type: 'pop', pitchFrequency: 440, gain: 0.35, soundTaxonKey: 'plantae' },
      { t: 0.6, type: 'pop', pitchFrequency: 440, gain: 0.35, soundTaxonKey: 'arachnida' },
      { t: 0.8, type: 'pop', pitchFrequency: 440, gain: 0.35, soundTaxonKey: 'mammalia' },
      { t: 1.0, type: 'highlight', gain: 0.6, soundTaxonKey: 'aves' },
      { t: 1.5, type: 'star', gain: 0.2 },
      { t: 1.8, type: 'bubble', gain: 0.25 },
      { t: 2.0, type: 'whoosh', gain: 0.2 },
    ];

    for (const set of sets) {
      const mock = createMockAudioContext();
      for (const cue of cueTypes) {
        SoundEngine.renderCueIntoContext(mock.ctx, mock.destination, cue, cue.t, set);
      }
      expect(mock.createdOscillators.length).toBeGreaterThan(5);
      expect(mock.bufferSources).toHaveLength(1);
    }

    // Verify taxon differentiation: bird chirp pitch (> 1300 Hz) vs mammal resonance (< 350 Hz)
    const birdMock = createMockAudioContext();
    SoundEngine.renderCueIntoContext(
      birdMock.ctx,
      birdMock.destination,
      { t: 0, type: 'pop', pitchFrequency: 440, gain: 0.35, soundTaxonKey: 'aves' },
      0,
      'taxon'
    );
    expect(birdMock.createdOscillators[0].frequencies[0]).toBeGreaterThanOrEqual(1300);

    const mammalMock = createMockAudioContext();
    SoundEngine.renderCueIntoContext(
      mammalMock.ctx,
      mammalMock.destination,
      { t: 0, type: 'pop', pitchFrequency: 440, gain: 0.35, soundTaxonKey: 'mammalia' },
      0,
      'taxon'
    );
    expect(mammalMock.createdOscillators[0].frequencies[0]).toBeLessThanOrEqual(330);
  });

  it('reuses cached white-noise AudioBuffer across multiple whoosh cues on the same context', () => {
    const mock = createMockAudioContext();
    let bufferAllocCount = 0;
    const origCreateBuffer = mock.ctx.createBuffer;
    mock.ctx.createBuffer = ((ch: number, len: number, sr: number) => {
      bufferAllocCount++;
      return origCreateBuffer(ch, len, sr);
    }) as typeof mock.ctx.createBuffer;

    for (let i = 0; i < 5; i++) {
      SoundEngine.renderCueIntoContext(
        mock.ctx,
        mock.destination,
        { t: i * 1.0, type: 'whoosh', gain: 0.2 },
        i * 1.0,
        'classic'
      );
    }

    expect(mock.bufferSources).toHaveLength(5);
    expect(bufferAllocCount).toBe(1);
  });

  it('reduces classic gain by 15% and brings taxon and zen loudness up to match classic without clipping', () => {
    const extractPeakGain = (ramps: string[]) => {
      const values = ramps.map((entry) => parseFloat(entry.split(':')[1] || '0'));
      return Math.max(0, ...values);
    };

    const classicMock = createMockAudioContext();
    SoundEngine.renderCueIntoContext(
      classicMock.ctx,
      classicMock.destination,
      { t: 0, type: 'pop', pitchFrequency: 440, gain: 0.35 },
      0,
      'classic'
    );
    const classicPopPeak = extractPeakGain(classicMock.createdGains[0].ramps);
    expect(CLASSIC_GAIN_SCALE).toBe(0.85);
    expect(classicPopPeak).toBeCloseTo(0.35 * 0.85, 5);

    const zenMock = createMockAudioContext();
    SoundEngine.renderCueIntoContext(
      zenMock.ctx,
      zenMock.destination,
      { t: 0, type: 'pop', pitchFrequency: 440, gain: 0.35 },
      0,
      'zen'
    );
    const zenPopPeak = extractPeakGain(zenMock.createdGains[0].ramps);
    expect(zenPopPeak).toBeGreaterThanOrEqual(0.25);
    expect(zenPopPeak).toBeLessThanOrEqual(0.35);

    for (const taxonKey of ['aves', 'hymenoptera', 'plantae', 'arachnida', 'mammalia']) {
      const taxonMock = createMockAudioContext();
      SoundEngine.renderCueIntoContext(
        taxonMock.ctx,
        taxonMock.destination,
        { t: 0, type: 'pop', pitchFrequency: 440, gain: 0.35, soundTaxonKey: taxonKey },
        0,
        'taxon'
      );
      const peak = extractPeakGain(taxonMock.createdGains[0].ramps);
      expect(peak).toBeGreaterThanOrEqual(0.15);
      expect(peak).toBeLessThanOrEqual(0.35);
    }
  });
});
