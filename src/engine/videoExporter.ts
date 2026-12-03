import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { ExportConfig, ExportProgress } from '../types/export';
import { SoundCue, SoundSetKey } from '../types/timeline';
import { SoundEngine, globalSoundEngine } from './soundEngine';

export interface VideoRenderFrameCallback {
  (timeSec: number, targetCanvas: HTMLCanvasElement): Promise<void>;
}

export interface QueuedEncoderLike {
  readonly encodeQueueSize: number;
  readonly state?: string;
  addEventListener?: (type: 'dequeue', listener: () => void) => void;
  removeEventListener?: (type: 'dequeue', listener: () => void) => void;
}

/**
 * Waits until a WebCodecs VideoEncoder / AudioEncoder queue drains below `maxQueueSize`
 * so native frame/sample memory stays strictly bounded during long exports.
 */
export function waitForEncoderQueue(
  encoder: QueuedEncoderLike,
  maxQueueSize: number,
  timeoutMs = 5000
): Promise<void> {
  if (encoder.encodeQueueSize < maxQueueSize || encoder.state === 'closed') {
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    let settled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let deadlineTimer: ReturnType<typeof setTimeout> | null = null;

    const finish = () => {
      if (settled) return;
      settled = true;
      encoder.removeEventListener?.('dequeue', onDequeue);
      if (pollTimer !== null) clearInterval(pollTimer);
      if (deadlineTimer !== null) clearTimeout(deadlineTimer);
      resolve();
    };

    const onDequeue = () => {
      if (encoder.encodeQueueSize < maxQueueSize || encoder.state === 'closed') {
        finish();
      }
    };

    encoder.addEventListener?.('dequeue', onDequeue);
    pollTimer = setInterval(onDequeue, 40);
    deadlineTimer = setTimeout(finish, timeoutMs);
  });
}

export async function exportToMp4(
  durationSeconds: number,
  soundCues: SoundCue[],
  config: ExportConfig,
  renderFrame: VideoRenderFrameCallback,
  onProgress?: (progress: ExportProgress) => void,
  soundSet: SoundSetKey = globalSoundEngine.getSoundSet()
): Promise<Blob> {
  const hasWebCodecs = typeof window !== 'undefined' && 'VideoEncoder' in window;

  if (hasWebCodecs) {
    try {
      return await exportWithWebCodecs(durationSeconds, soundCues, config, renderFrame, onProgress, soundSet);
    } catch (err) {
      console.warn('WebCodecs failed, falling back to MediaRecorder:', err);
      return await exportWithMediaRecorder(durationSeconds, soundCues, config, renderFrame, onProgress, soundSet);
    }
  } else {
    return await exportWithMediaRecorder(durationSeconds, soundCues, config, renderFrame, onProgress, soundSet);
  }
}

async function findSupportedVideoCodec(width: number, height: number, fps: number): Promise<string> {
  // Profiles: Level 4.2 handles up to 1080p60 smoothly; Level 4.0 handles 1080p30
  const candidateCodecs = [
    'avc1.4d002a', // Main Profile, Level 4.2
    'avc1.64002a', // High Profile, Level 4.2
    'avc1.420028', // Baseline Profile, Level 4.0
    'avc1.42002a', // Baseline Profile, Level 4.2
    'avc1.42001f', // Baseline Profile, Level 3.1 (only works up to 720p)
  ];

  if (typeof VideoEncoder !== 'undefined' && typeof VideoEncoder.isConfigSupported === 'function') {
    for (const codec of candidateCodecs) {
      try {
        const support = await VideoEncoder.isConfigSupported({
          codec,
          width,
          height,
          bitrate: 5_000_000,
          framerate: fps,
        });
        if (support.supported) {
          return codec;
        }
      } catch {
        // Try next codec
      }
    }
  }

  return 'avc1.4d002a';
}

async function checkAudioEncoderSupport(sampleRate: number, numChannels: number): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioEncoder.isConfigSupported !== 'function') {
    return false;
  }
  try {
    const support = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      numberOfChannels: numChannels,
      sampleRate,
      bitrate: 128000,
    });
    return !!support.supported;
  } catch {
    return false;
  }
}

async function exportWithWebCodecs(
  durationSeconds: number,
  soundCues: SoundCue[],
  config: ExportConfig,
  renderFrame: VideoRenderFrameCallback,
  onProgress?: (progress: ExportProgress) => void,
  soundSet: SoundSetKey = 'classic'
): Promise<Blob> {
  const speed = config.speed && config.speed > 0 ? config.speed : 1.0;
  const outputDuration = durationSeconds / speed;

  // H.264 requires even dimensions
  const width = Math.floor(config.width / 2) * 2;
  const height = Math.floor(config.height / 2) * 2;
  const fps = config.fps || 30;
  const totalFrames = Math.max(1, Math.ceil(outputDuration * fps));

  const videoCodec = await findSupportedVideoCodec(width, height, fps);

  // Check if AudioEncoder with AAC is supported
  const canEncodeAudio = await checkAudioEncoderSupport(44100, 2);

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    ...(canEncodeAudio
      ? {
          audio: {
            codec: 'aac' as const,
            numberOfChannels: 2,
            sampleRate: 44100,
          },
        }
      : {}),
    fastStart: 'in-memory',
  });

  // 1. Audio Encoding in bounded 30 s segments (avoids huge OfflineAudioContexts & queue overflow)
  if (canEncodeAudio && soundCues.length > 0 && outputDuration > 0) {
    onProgress?.({
      currentFrame: 0,
      totalFrames,
      percentage: 5,
      phase: 'encoding',
    });

    const AUDIO_SEGMENT_SEC = 30;
    let audioEncoder: AudioEncoder | null = null;

    try {
      const scaledCues = soundCues.map((c) => ({
        ...c,
        t: c.t / speed,
      }));
      const sampleRate = 44100;
      const numChannels = 2;

      let audioEncoderError: Error | null = null;
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (e) => {
          audioEncoderError = e instanceof Error ? e : new Error(String(e));
          console.warn('AudioEncoder warning:', e);
        },
      });

      audioEncoder.configure({
        codec: 'mp4a.40.2', // AAC-LC
        numberOfChannels: numChannels,
        sampleRate,
        bitrate: 128000,
      });

      const samplesPerChunk = 1024;
      let globalSampleOffset = 0;
      let chunkYieldCounter = 0;

      for (let segStart = 0; segStart < outputDuration; segStart += AUDIO_SEGMENT_SEC) {
        if (audioEncoderError) break;
        const segDur = Math.min(AUDIO_SEGMENT_SEC, outputDuration - segStart);
        const audioBuffer = await SoundEngine.renderOfflineAudioSegment(
          scaledCues,
          segStart,
          segDur,
          soundSet
        );
        const totalSamples = audioBuffer.length;

        for (let offset = 0; offset < totalSamples; offset += samplesPerChunk) {
          if (audioEncoderError) break;

          await waitForEncoderQueue(audioEncoder, 32);

          const chunkLength = Math.min(samplesPerChunk, totalSamples - offset);
          const planarData = new Float32Array(chunkLength * numChannels);

          for (let ch = 0; ch < numChannels; ch++) {
            const channelData = audioBuffer.getChannelData(ch);
            planarData.set(channelData.subarray(offset, offset + chunkLength), ch * chunkLength);
          }

          const audioData = new AudioData({
            format: 'f32-planar',
            sampleRate,
            numberOfFrames: chunkLength,
            numberOfChannels: numChannels,
            timestamp: Math.round((globalSampleOffset / sampleRate) * 1_000_000),
            data: planarData,
          });

          try {
            audioEncoder.encode(audioData);
          } finally {
            audioData.close();
          }

          globalSampleOffset += chunkLength;
          chunkYieldCounter++;
          if (chunkYieldCounter % 64 === 0) {
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
        }
      }

      if (!audioEncoderError) {
        await audioEncoder.flush();
      }
    } catch (audioErr) {
      console.warn('The audio track could not be encoded, continuing without sound:', audioErr);
    } finally {
      if (audioEncoder && audioEncoder.state !== 'closed') {
        try {
          audioEncoder.close();
        } catch {
          // Ignore close errors
        }
      }
    }
  }

  // 2. Video Encoding with queue backpressure & guaranteed native resource cleanup
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  let videoError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => {
      videoError = e instanceof Error ? e : new Error(String(e));
      console.error('VideoEncoder error:', e);
    },
  });

  try {
    videoEncoder.configure({
      codec: videoCodec,
      width,
      height,
      bitrate: 6_000_000,
      framerate: fps,
    });

    for (let f = 0; f < totalFrames; f++) {
      if (videoError) throw videoError;

      // Prevent unbounded native VideoFrame buildup inside GPU/encoder queue
      await waitForEncoderQueue(videoEncoder, 6);
      if (videoError) throw videoError;

      const outputTime = f / fps;
      const timelineTime = Math.min(durationSeconds, outputTime * speed);
      await renderFrame(timelineTime, canvas);

      const timestampUs = Math.round(outputTime * 1_000_000);
      const videoFrame = new VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: Math.round((1 / fps) * 1_000_000),
      });

      const isKeyframe = f % (fps * 2) === 0;
      try {
        videoEncoder.encode(videoFrame, { keyFrame: isKeyframe });
      } finally {
        videoFrame.close();
      }

      if (onProgress) {
        onProgress({
          currentFrame: f + 1,
          totalFrames,
          percentage: Math.round(5 + ((f + 1) / totalFrames) * 90),
          phase: 'rendering',
        });
      }

      // Yield to event loop to keep UI and progress bar responsive
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    if (videoError) throw videoError;

    await videoEncoder.flush();
  } finally {
    if (videoEncoder.state !== 'closed') {
      try {
        videoEncoder.close();
      } catch {
        // Ignore close errors
      }
    }
    canvas.width = 0;
    canvas.height = 0;
  }

  // 3. Finalize MP4
  onProgress?.({
    currentFrame: totalFrames,
    totalFrames,
    percentage: 100,
    phase: 'muxing',
  });

  muxer.finalize();
  return new Blob([target.buffer], { type: 'video/mp4' });
}

// Fallback for browsers without WebCodecs
async function exportWithMediaRecorder(
  durationSeconds: number,
  soundCues: SoundCue[],
  config: ExportConfig,
  renderFrame: VideoRenderFrameCallback,
  onProgress?: (progress: ExportProgress) => void,
  soundSet: SoundSetKey = 'classic'
): Promise<Blob> {
  const speed = config.speed && config.speed > 0 ? config.speed : 1.0;
  const outputDuration = durationSeconds / speed;

  const width = Math.floor(config.width / 2) * 2;
  const height = Math.floor(config.height / 2) * 2;
  const fps = config.fps || 30;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const stream = canvas.captureStream(fps);

  // Audio setup via Web Audio
  let audioCtx: AudioContext | null = null;
  if (soundCues.length > 0 && typeof window !== 'undefined') {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioCtx();
      const dest = audioCtx.createMediaStreamDestination();
      for (const track of dest.stream.getAudioTracks()) {
        stream.addTrack(track);
      }
      const startTime = audioCtx.currentTime + 0.05;
      for (const cue of soundCues) {
        const cueTime = cue.t / speed;
        if (cueTime >= 0 && cueTime < outputDuration) {
          SoundEngine.renderCueIntoContext(audioCtx, dest, cue, startTime + cueTime, soundSet);
        }
      }
    } catch {
      // Audio optional on failure
    }
  }

  let mimeType = 'video/webm';
  if (typeof MediaRecorder !== 'undefined') {
    if (MediaRecorder.isTypeSupported('video/mp4;codecs=avc1')) {
      mimeType = 'video/mp4;codecs=avc1';
    } else if (MediaRecorder.isTypeSupported('video/mp4')) {
      mimeType = 'video/mp4';
    } else if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')) {
      mimeType = 'video/webm;codecs=vp9,opus';
    } else if (MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')) {
      mimeType = 'video/webm;codecs=vp8,opus';
    }
  }

  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const totalFrames = Math.max(1, Math.ceil(outputDuration * fps));
  recorder.start();

  try {
    for (let f = 0; f < totalFrames; f++) {
      const outputTime = f / fps;
      const timelineTime = Math.min(durationSeconds, outputTime * speed);
      await renderFrame(timelineTime, canvas);
      await new Promise((r) => setTimeout(r, 1000 / fps));

      if (onProgress) {
        onProgress({
          currentFrame: f + 1,
          totalFrames,
          percentage: Math.round(((f + 1) / totalFrames) * 100),
          phase: 'rendering',
        });
      }
    }

    recorder.stop();
    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
  } finally {
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
    canvas.width = 0;
    canvas.height = 0;
  }

  return new Blob(chunks, { type: mimeType });
}
