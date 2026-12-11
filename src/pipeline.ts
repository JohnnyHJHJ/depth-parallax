import type { AppState, Store } from './state';
import { needsDepth, needsRelayer } from './state';
import type { DepthMap, LayerSet } from './types';

export type Progress = (p: { stage: string; fraction: number }) => void;

export interface PipelineDeps {
  depth(s: AppState, progress: Progress): Promise<DepthMap>;
  layers(s: AppState, progress: Progress): Promise<LayerSet>;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Runs depth and layer jobs off store changes. Depth: latest request wins. Layers: one job in flight
 * at a time (the models can't run concurrently); changes meanwhile queue a single rerun with the latest
 * settings, and results from superseded runs are dropped. busy is cleared on every exit path.
 */
export function createPipeline(store: Store, deps: PipelineDeps): void {
  let depthJob = 0;
  let layersGen = 0;
  let layersRunning = false;
  let layersPending = false;

  function startDepth(s: AppState) {
    const id = ++depthJob;
    layersGen++; // any running layer job belongs to the old depth
    const current = () => id === depthJob;
    deps.depth(s, p => { if (current()) store.set({ busy: p }); }).then(
      depth => { if (current()) store.set({ depth, busy: undefined }); },
      e => { if (current()) store.set({ busy: undefined, error: `Couldn't work out depth: ${message(e)}` }); },
    );
  }

  function requestLayers() {
    const s = store.get();
    if (!s.file || !s.depth) return;
    if (layersRunning) { layersPending = true; return; }
    layersRunning = true;
    layersPending = false;
    const gen = ++layersGen;
    const current = () => gen === layersGen && !layersPending;
    const settle = (apply: () => void) => {
      layersRunning = false;
      if (current()) apply();
      if (layersPending) requestLayers();
    };
    deps.layers(s, p => { if (current()) store.set({ busy: p }); }).then(
      layers => settle(() => store.set({ layers, busy: undefined })),
      e => settle(() => store.set({ busy: undefined, error: `Couldn't fill hidden areas: ${message(e)}` })),
    );
  }

  store.subscribe((s, prev) => {
    if (needsDepth(prev, s)) { if (s.file) startDepth(s); }
    else if (needsRelayer(prev, s)) requestLayers();
  });
}
