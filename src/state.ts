import type { AspectId, CameraPose, DepthMap, LayerSet, MotionSettings, SplitOptions } from './types';
import { DEFAULT_MOTION } from './camera/tracks';

export interface AppState {
  file?: { bitmap: ImageBitmap; name: string };
  depth?: DepthMap;
  /** Own depth map; when absent the depth model is used. */
  userDepth?: File;
  userDepthInvert: boolean;
  split: SplitOptions;
  layers?: LayerSet;
  motion: MotionSettings;
  aspect: AspectId;
  framing: { pan: { x: number; y: number }; zoom: number };
  fps: 30 | 60;
  dragMode: 'pan' | 'orbit';
  editing: 'start' | 'end';
  playing: boolean;
  debugView: 'none' | 'depth' | 'layers';
  busy?: { stage: string; fraction: number };
  exporting?: number;
  error?: string;
  canExport: boolean;
}

export function initialState(): AppState {
  return {
    userDepthInvert: false,
    split: { count: 'auto', splitDepth: null },
    motion: { ...DEFAULT_MOTION },
    aspect: '9:16',
    framing: { pan: { x: 0, y: 0 }, zoom: 1 },
    fps: 30,
    dragMode: 'pan',
    editing: 'end',
    playing: true,
    debugView: 'none',
    canExport: true,
  };
}

export interface Store {
  get(): AppState;
  set(patch: Partial<AppState>): void;
  subscribe(fn: (s: AppState, prev: AppState) => void): () => void;
}

export function createStore(initial: AppState): Store {
  let state = initial;
  const subs = new Set<(s: AppState, prev: AppState) => void>();
  return {
    get: () => state,
    set(patch) {
      const prev = state;
      state = { ...state, ...patch };
      for (const fn of [...subs]) fn(state, prev);
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

/** Depth has to be (re)computed: new photo, or a change of depth source. */
export function needsDepth(prev: AppState, next: AppState): boolean {
  if (prev.file !== next.file) return true;
  if (prev.userDepth !== next.userDepth) return true;
  return !!next.userDepth && prev.userDepthInvert !== next.userDepthInvert;
}

/** Layers have to be rebuilt: new depth, or a change of layer split. */
export function needsRelayer(prev: AppState, next: AppState): boolean {
  return prev.depth !== next.depth
    || prev.split.count !== next.split.count
    || prev.split.splitDepth !== next.split.splitDepth;
}

export const POSE_LIMITS: Record<keyof CameraPose, [number, number]> = {
  x: [-0.3, 0.3],
  y: [-0.3, 0.3],
  dolly: [-0.3, 0.4],
  yaw: [-0.25, 0.25],
  pitch: [-0.15, 0.15],
};
