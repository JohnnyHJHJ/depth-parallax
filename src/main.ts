import './ui/styles.css';
import { createStore, initialState, type AppState } from './state';
import { createPipeline } from './pipeline';
import { buildControls } from './ui/controls';
import { createPreview } from './ui/preview';
import { bindStatus } from './ui/progress';
import { loadImageFile } from './image/load';
import { estimateDepth, depthConfig } from './depth/estimate';
import { loadUserDepth } from './depth/userDepth';
import { buildLayerSet } from './layers/build';
import { exportMp4, NO_EXPORT_MESSAGE } from './export/encode';
import { exportFilename } from './framing/filename';
import { ASPECTS } from './framing/aspect';
import { browserSupportsEncoder, pickH264Codec } from './platform/capabilities';
import type { DepthMap } from './types';

const params = new URLSearchParams(location.search);
depthConfig.forceWasm = params.has('wasm');
const forceNoExport = params.has('noexport');

const store = createStore(initialState());
const preview = createPreview(store);
let exportAbort: AbortController | undefined;
const updateStatus = bindStatus(store, () => exportAbort?.abort());
const updateControls = buildControls(document.getElementById('panel')!, store, {
  pickDepthFile: f => store.set({ userDepth: f }),
});
const exportBtn = document.getElementById('export-btn') as HTMLButtonElement;
const empty = document.getElementById('empty')!;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

createPipeline(store, {
  async depth(s, progress): Promise<DepthMap> {
    const { width: w, height: h } = s.file!.bitmap;
    return s.userDepth ? loadUserDepth(s.userDepth, w, h, s.userDepthInvert) : estimateDepth(s.file!.bitmap, progress);
  },
  async layers(s, progress) {
    const { bitmap } = s.file!;
    const c = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    return buildLayerSet(ctx.getImageData(0, 0, bitmap.width, bitmap.height), s.depth!, s.split, progress);
  },
});

async function checkExport(s: AppState) {
  const { w, h } = ASPECTS[s.aspect];
  const ok = !forceNoExport && !!(await pickH264Codec(w, h, s.fps, browserSupportsEncoder));
  if (store.get().aspect === s.aspect && store.get().fps === s.fps) store.set({ canExport: ok });
}

store.subscribe((s, prev) => {
  if (prev.layers !== s.layers) preview.setLayers(s.layers);
  if (prev.aspect !== s.aspect || prev.fps !== s.fps) void checkExport(s);
  render(s, prev);
});

function render(s: AppState, prev?: AppState) {
  updateControls(s);
  updateStatus(s);
  preview.update(s, prev);
  empty.hidden = !!s.file;
  exportBtn.disabled = !s.layers || !s.canExport || s.exporting !== undefined || !!s.busy;
  exportBtn.title = s.canExport ? '' : NO_EXPORT_MESSAGE;
}

async function openFile(file: File) {
  if (!file.type.startsWith('image/') && !/\.(hei[cf])$/i.test(file.name)) {
    store.set({ error: `"${file.name}" isn't a photo. Open a JPEG, PNG, WebP or HEIC image.` });
    return;
  }
  try {
    store.set({ busy: { stage: 'Opening photo', fraction: 0 }, error: undefined });
    const loaded = await loadImageFile(file);
    const old = store.get().file?.bitmap;
    store.set({ file: loaded, depth: undefined, layers: undefined, userDepth: undefined, framing: { pan: { x: 0, y: 0 }, zoom: 1 } });
    old?.close();
  } catch (e) {
    store.set({ busy: undefined, error: message(e) });
  }
}

// Finished clips: desktops download straight away; touch devices get a Save or share button,
// because iPad Safari needs a tap to open the share sheet (Save Video puts it in Photos).
const ready = document.getElementById('ready')!;
const readyShare = document.getElementById('ready-share') as HTMLButtonElement;
const readyDownload = document.getElementById('ready-download') as HTMLAnchorElement;
let readyFile: File | undefined;
function showReady(file: File) {
  if (readyDownload.href) URL.revokeObjectURL(readyDownload.href);
  readyFile = file;
  readyDownload.href = URL.createObjectURL(file);
  readyDownload.download = file.name;
  readyShare.hidden = !navigator.canShare?.({ files: [file] });
  ready.hidden = false;
  if (!matchMedia('(pointer: coarse)').matches) readyDownload.click();
}
readyShare.addEventListener('click', () => {
  if (readyFile) navigator.share({ files: [readyFile] }).catch(() => { /* closed the share sheet */ });
});
document.getElementById('ready-close')!.addEventListener('click', () => { ready.hidden = true; });

async function runExport() {
  const s = store.get();
  if (!s.layers || !s.file) return;
  exportAbort = new AbortController();
  ready.hidden = true;
  store.set({ exporting: 0, playing: s.playing });
  try {
    const blob = await exportMp4({
      layers: s.layers, framing: s.framing, motion: s.motion, aspect: s.aspect, fps: s.fps,
      onProgress: f => store.set({ exporting: f }), signal: exportAbort.signal,
    });
    store.set({ exporting: undefined });
    showReady(new File([blob], exportFilename(s.file.name, s.motion, s.aspect), { type: 'video/mp4' }));
  } catch (e) {
    const cancelled = e instanceof DOMException && e.name === 'AbortError';
    store.set({ exporting: undefined, error: cancelled ? undefined : `Export failed: ${message(e)}` });
  }
}

// Inputs: file pickers, drag and drop, paste.
for (const id of ['file-input', 'file-input-2']) {
  const input = document.getElementById(id) as HTMLInputElement;
  input.addEventListener('change', () => { const f = input.files?.[0]; if (f) void openFile(f); input.value = ''; });
}
exportBtn.addEventListener('click', () => void runExport());
window.addEventListener('dragover', e => { e.preventDefault(); empty.classList.add('drag'); });
window.addEventListener('dragleave', () => empty.classList.remove('drag'));
window.addEventListener('drop', e => {
  e.preventDefault();
  empty.classList.remove('drag');
  const f = e.dataTransfer?.files[0];
  if (f) void openFile(f);
});
window.addEventListener('paste', e => {
  const f = [...(e.clipboardData?.files ?? [])].find(x => x.type.startsWith('image/'));
  if (f) void openFile(f);
});

render(store.get());
void checkExport(store.get());

// Dev hook for automated checks.
if (import.meta.env.DEV) (window as unknown as { __app: unknown }).__app = { store, openFile };

// Installable app: offline shell (production only, so dev reloads stay fresh).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => { /* still works online */ });
}
