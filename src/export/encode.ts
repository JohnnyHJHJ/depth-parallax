import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import type { AspectId, LayerSet, MotionSettings } from '../types';
import { ASPECTS, overscanFor } from '../framing/aspect';
import { poseAt } from '../camera/tracks';
import { ParallaxRenderer } from '../render/renderer';
import { browserSupportsEncoder, pickH264Codec } from '../platform/capabilities';
import { bitrateFor, frameTimestampsUs } from './frames';

export interface ExportOptions {
  layers: LayerSet;
  framing: { pan: { x: number; y: number }; zoom: number };
  motion: MotionSettings;
  aspect: AspectId;
  fps: 30 | 60;
  onProgress: (fraction: number) => void;
  signal: AbortSignal;
}

export const NO_EXPORT_MESSAGE = "This browser can't export MP4. Try the latest Chrome, Edge or Safari.";

/** Render every frame offscreen at the output size, encode H.264 with WebCodecs, mux to MP4. */
export async function exportMp4(opts: ExportOptions): Promise<Blob> {
  const { w, h } = ASPECTS[opts.aspect];
  const codec = await pickH264Codec(w, h, opts.fps, browserSupportsEncoder);
  if (!codec) throw new Error(NO_EXPORT_MESSAGE);

  const canvas = new OffscreenCanvas(w, h);
  const renderer = new ParallaxRenderer(canvas);
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: 'avc', width: w, height: h, frameRate: opts.fps }, fastStart: 'in-memory' });
  let failure: Error | undefined;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: e => { failure = e instanceof Error ? e : new Error(String(e)); },
  });
  try {
    encoder.configure({ codec, width: w, height: h, bitrate: bitrateFor(w, h, opts.fps), framerate: opts.fps, avc: { format: 'avc' } });
    renderer.setLayers(opts.layers);
    renderer.setFraming(w, h, opts.framing, overscanFor(opts.motion, w / h));
    const times = frameTimestampsUs(opts.motion.durationSec, opts.fps);
    const durationUs = opts.motion.durationSec * 1_000_000;
    const frameDur = Math.round(1_000_000 / opts.fps);
    const keyEvery = opts.fps * 2;
    for (let i = 0; i < times.length; i++) {
      if (opts.signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      if (failure) throw failure;
      renderer.setPose(poseAt(opts.motion, times[i] / durationUs), opts.motion.focusDepth, opts.motion.depthIntensity);
      renderer.render();
      const frame = new VideoFrame(canvas, { timestamp: times[i], duration: frameDur });
      encoder.encode(frame, { keyFrame: i % keyEvery === 0 });
      frame.close();
      // Back-pressure keeps memory flat on tablets.
      if (encoder.encodeQueueSize > 8) await encoder.flush();
      opts.onProgress((i + 1) / times.length);
      // Yield now and then so progress paints and Cancel stays clickable even when the encoder keeps up.
      if (i % 10 === 9) await new Promise(r => setTimeout(r, 0));
    }
    await encoder.flush();
    if (failure) throw failure;
    muxer.finalize();
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    if (encoder.state !== 'closed') encoder.close();
    renderer.dispose();
  }
}
