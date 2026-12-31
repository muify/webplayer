import type { EqualizerPreset } from '../../../shared/types';

/**
 * Shared Web Audio output chain used by both playback engines:
 * input gain (bus) -> EQ biquad filters (EQ_PRESETS) -> optional normalize compressor -> master gain -> destination.
 */

export interface AudioChain {
  input: GainNode;
  setVolume(volume: number, muted: boolean): void;
  setAudioChain(equalizerPreset: EqualizerPreset, normalizeVolume: boolean): void;
  /**
   * Updates the source channel count. DynamicsCompressorNode only accepts mono/stereo, so the
   * normalize-volume stage is bypassed for >2-channel sources to avoid folding surround to stereo.
   */
  setSourceChannels(channels: number): void;
  dispose(): void;
}

export const EQ_PRESETS: Record<
  EqualizerPreset,
  Array<{ type: BiquadFilterType; frequency: number; gain: number; q?: number }>
> = {
  flat: [],
  bass: [
    { type: 'lowshelf', frequency: 110, gain: 6 },
    { type: 'peaking', frequency: 250, gain: 2, q: 0.9 }
  ],
  rock: [
    { type: 'lowshelf', frequency: 120, gain: 3 },
    { type: 'peaking', frequency: 1200, gain: -1.5, q: 1 },
    { type: 'highshelf', frequency: 3800, gain: 4 }
  ],
  pop: [
    { type: 'lowshelf', frequency: 120, gain: 2 },
    { type: 'peaking', frequency: 1000, gain: 3, q: 1 },
    { type: 'highshelf', frequency: 5000, gain: 3 }
  ],
  vocal: [
    { type: 'lowshelf', frequency: 120, gain: -2 },
    { type: 'peaking', frequency: 1800, gain: 4, q: 1 },
    { type: 'highshelf', frequency: 4500, gain: 2 }
  ],
  electronic: [
    { type: 'lowshelf', frequency: 90, gain: 5 },
    { type: 'peaking', frequency: 900, gain: -2, q: 1 },
    { type: 'highshelf', frequency: 6000, gain: 4 }
  ]
};

const DEFAULT_VOLUME = 0.8;
const NORMALIZE_COMPRESSOR = {
  threshold: -18,
  knee: 12,
  ratio: 4,
  attack: 0.01,
  release: 0.25
};

function disconnectQuietly(node: AudioNode | null | undefined): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Already disconnected or unsupported fake.
  }
}

export function createAudioChain(ctx: AudioContext): AudioChain {
  const bus = ctx.createGain();
  const master = ctx.createGain();
  master.gain.value = DEFAULT_VOLUME;
  master.connect(ctx.destination);

  let equalizerPreset: EqualizerPreset = 'flat';
  let normalizeVolume = false;
  let sourceChannels = 2;
  let chainNodes: AudioNode[] = [];
  let disposed = false;

  const rebuild = (): void => {
    disconnectQuietly(bus);
    for (const node of chainNodes) disconnectQuietly(node);
    chainNodes = [];
    let node: AudioNode = bus;
    for (const band of EQ_PRESETS[equalizerPreset] ?? []) {
      if (!band.gain) continue;
      const filter = ctx.createBiquadFilter();
      filter.type = band.type;
      filter.frequency.value = band.frequency;
      filter.gain.value = band.gain;
      if (band.q !== undefined) filter.Q.value = band.q;
      node.connect(filter);
      node = filter;
      chainNodes.push(filter);
    }
    if (normalizeVolume && sourceChannels <= 2) {
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = NORMALIZE_COMPRESSOR.threshold;
      compressor.knee.value = NORMALIZE_COMPRESSOR.knee;
      compressor.ratio.value = NORMALIZE_COMPRESSOR.ratio;
      compressor.attack.value = NORMALIZE_COMPRESSOR.attack;
      compressor.release.value = NORMALIZE_COMPRESSOR.release;
      node.connect(compressor);
      node = compressor;
      chainNodes.push(compressor);
    }
    node.connect(master);
  };

  rebuild();

  return {
    input: bus,
    setVolume(volume: number, muted: boolean): void {
      if (disposed) return;
      const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : DEFAULT_VOLUME));
      master.gain.setValueAtTime(muted ? 0 : clamped, ctx.currentTime);
    },
    setAudioChain(nextPreset: EqualizerPreset, nextNormalize: boolean): void {
      if (disposed) return;
      if (equalizerPreset === nextPreset && normalizeVolume === nextNormalize) return;
      equalizerPreset = nextPreset;
      normalizeVolume = nextNormalize;
      rebuild();
    },
    setSourceChannels(channels: number): void {
      if (disposed) return;
      const next = Number.isFinite(channels) && channels >= 1 ? Math.floor(channels) : 2;
      if (next === sourceChannels) return;
      const wasCompressed = normalizeVolume && sourceChannels <= 2;
      sourceChannels = next;
      const nowCompressed = normalizeVolume && sourceChannels <= 2;
      if (wasCompressed !== nowCompressed) rebuild();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      disconnectQuietly(bus);
      for (const node of chainNodes) disconnectQuietly(node);
      chainNodes = [];
      disconnectQuietly(master);
    }
  };
}
