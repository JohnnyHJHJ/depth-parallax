export type EasingKind = 'linear' | 'easeInOut' | 'smooth';
export type PresetId = 'pushIn' | 'pullOut' | 'panLeft' | 'panRight' | 'panUp' | 'panDown' | 'orbit' | 'wiggle';
export type LoopMode = 'off' | 'pingpong';
export type AspectId = '9:16' | '4:5' | '1:1' | '16:9';
export type LayerCount = 'auto' | 2 | 3;

/** x,y: camera offset in units of frame half-height. dolly: fraction of base distance (+ = closer). yaw/pitch: radians around focus point. */
export interface CameraPose { x: number; y: number; dolly: number; yaw: number; pitch: number }

export interface MotionSettings {
  mode: 'preset' | 'startEnd';
  preset: PresetId;
  strength: number;        // 0..1, preset mode only
  durationSec: number;     // 3..15
  speed: number;           // whole plays of the move per clip, 1..4
  easing: EasingKind;
  loop: LoopMode;          // ignored for closed paths
  start: CameraPose;       // startEnd mode
  end: CameraPose;         // startEnd mode
  focusDepth: number;      // 0 (far)..1 (near): this depth stays still
  depthIntensity: number;  // 0..1
}

/** Normalized depth: 0 = far, 1 = near. Row-major, length width*height. */
export interface DepthMap { width: number; height: number; data: Float32Array }

export interface Layer { image: ImageData; alpha: Float32Array; depth: DepthMap }
/** Back (index 0, alpha all 1) to front. */
export interface LayerSet { width: number; height: number; layers: Layer[] }

export interface SplitOptions { count: LayerCount; splitDepth: number | null } // null = automatic
