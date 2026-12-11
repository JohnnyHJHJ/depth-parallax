import { createStore, initialState } from '../src/state';
import { createPipeline } from '../src/pipeline';
import type { DepthMap, LayerSet } from '../src/types';

function deferred<T>() {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
const tick = () => new Promise(r => setTimeout(r, 0));
const depthMap = (): DepthMap => ({ width: 1, height: 1, data: new Float32Array(1) });
const layerSet = (tag: number): LayerSet => ({ width: tag, height: 1, layers: [] });
const file = { bitmap: { width: 1, height: 1 } as ImageBitmap, name: 'a.jpg' };

function setup() {
  const store = createStore(initialState());
  const depthCalls: ReturnType<typeof deferred<DepthMap>>[] = [];
  const layerCalls: { split: unknown; d: ReturnType<typeof deferred<LayerSet>> }[] = [];
  createPipeline(store, {
    depth: () => { const d = deferred<DepthMap>(); depthCalls.push(d); return d.promise; },
    layers: s => { const d = deferred<LayerSet>(); layerCalls.push({ split: s.split, d }); return d.promise; },
  });
  return { store, depthCalls, layerCalls };
}

test('changing layers while depth is pending keeps the depth result', async () => {
  const { store, depthCalls, layerCalls } = setup();
  store.set({ file });
  store.set({ split: { count: 3, splitDepth: null } });
  expect(layerCalls).toHaveLength(0);
  depthCalls[0].resolve(depthMap());
  await tick();
  expect(store.get().depth).toBeDefined();
  expect(layerCalls).toHaveLength(1);
  expect(layerCalls[0].split).toEqual({ count: 3, splitDepth: null });
  layerCalls[0].d.resolve(layerSet(1));
  await tick();
  expect(store.get().layers?.width).toBe(1);
  expect(store.get().busy).toBeUndefined();
});

test('only one layer job runs at a time; the latest settings win', async () => {
  const { store, depthCalls, layerCalls } = setup();
  store.set({ file });
  depthCalls[0].resolve(depthMap());
  await tick();
  expect(layerCalls).toHaveLength(1);
  store.set({ split: { count: 'auto', splitDepth: 0.3 } });
  store.set({ split: { count: 'auto', splitDepth: 0.4 } });
  store.set({ split: { count: 'auto', splitDepth: 0.5 } });
  expect(layerCalls).toHaveLength(1);
  layerCalls[0].d.resolve(layerSet(1));
  await tick();
  expect(store.get().layers).toBeUndefined();
  expect(layerCalls).toHaveLength(2);
  expect(layerCalls[1].split).toEqual({ count: 'auto', splitDepth: 0.5 });
  layerCalls[1].d.resolve(layerSet(2));
  await tick();
  expect(store.get().layers?.width).toBe(2);
  expect(store.get().busy).toBeUndefined();
});

test('a newer photo discards an older depth result', async () => {
  const { store, depthCalls } = setup();
  store.set({ file });
  const file2 = { ...file, name: 'b.jpg' };
  store.set({ file: file2 });
  const d1 = depthMap();
  depthCalls[0].resolve(d1);
  await tick();
  expect(store.get().depth).toBeUndefined();
  depthCalls[1].resolve(depthMap());
  await tick();
  expect(store.get().depth).toBeDefined();
  expect(store.get().depth).not.toBe(d1);
});

test('a failed layer job shows an error and clears busy', async () => {
  const { store, depthCalls, layerCalls } = setup();
  store.set({ file });
  depthCalls[0].resolve(depthMap());
  await tick();
  layerCalls[0].d.reject(new Error('boom'));
  await tick();
  expect(store.get().error).toContain('boom');
  expect(store.get().busy).toBeUndefined();
});
