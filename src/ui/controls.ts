import type { Store, AppState } from '../state';
import type { AspectId, EasingKind, LayerCount, LoopMode, PresetId } from '../types';
import { ASPECTS } from '../framing/aspect';
import { isClosedPath, ZERO_POSE } from '../camera/tracks';

type Opt<T> = { value: T; label: string };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> & { cls?: string } = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const { cls, ...rest } = props;
  const e: HTMLElementTagNameMap[K] = Object.assign(document.createElement(tag), rest);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}

/** Segmented buttons; returns a setter for the current value and disabled options. */
export function segmented<T>(host: HTMLElement, opts: Opt<T>[], onPick: (v: T) => void, label: string) {
  host.setAttribute('role', 'group');
  host.setAttribute('aria-label', label);
  const btns = opts.map(o => {
    const b = el('button', { type: 'button', textContent: o.label });
    b.addEventListener('click', () => onPick(o.value));
    host.append(b);
    return b;
  });
  return (current: T, disabled: (v: T) => boolean = () => false) => {
    opts.forEach((o, i) => {
      btns[i].setAttribute('aria-pressed', String(o.value === current));
      btns[i].disabled = disabled(o.value);
    });
  };
}

function slider(name: string, min: number, max: number, step: number, fmt: (v: number) => string, onInput: (v: number) => void, extraCls = '') {
  const input = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), cls: extraCls });
  input.setAttribute('aria-label', name);
  const val = el('span', { cls: 'val' });
  input.addEventListener('input', () => { val.textContent = fmt(Number(input.value)); onInput(Number(input.value)); });
  const row = el('div', { cls: 'row' }, el('span', { cls: 'name', textContent: name }), input, val);
  return {
    row,
    set(v: number) { if (document.activeElement !== input) input.value = String(v); val.textContent = fmt(v); },
  };
}

const PRESETS: Opt<PresetId>[] = [
  { value: 'pushIn', label: 'Push in' }, { value: 'pullOut', label: 'Pull out' },
  { value: 'panLeft', label: 'Pan left' }, { value: 'panRight', label: 'Pan right' },
  { value: 'panUp', label: 'Pan up' }, { value: 'panDown', label: 'Pan down' },
  { value: 'orbit', label: 'Orbit' }, { value: 'wiggle', label: 'Wiggle' },
];
const pct = (v: number) => `${Math.round(v * 100)}%`;

export function buildControls(panel: HTMLElement, store: Store, actions: { pickDepthFile(f: File): void }): (s: AppState) => void {
  const set = store.set;
  const motion = (patch: Partial<AppState['motion']>) => set({ motion: { ...store.get().motion, ...patch } });

  // Format
  const fmtSeg = el('div', { cls: 'seg' });
  const setFormat = segmented(fmtSeg, (Object.keys(ASPECTS) as AspectId[]).map(a => ({ value: a, label: a })), a => set({ aspect: a, framing: { pan: { x: 0, y: 0 }, zoom: 1 } }), 'Format');
  const fmtNote = el('p', { cls: 'note' });
  panel.append(el('section', { cls: 'group' }, el('h2', { textContent: 'Format' }), fmtSeg, fmtNote));

  // Camera move
  const modeSeg = el('div', { cls: 'seg' });
  const setMode = segmented(modeSeg, [{ value: 'preset', label: 'Preset' }, { value: 'startEnd', label: 'Start & end' }] as Opt<'preset' | 'startEnd'>[],
    m => set({ motion: { ...store.get().motion, mode: m }, playing: m === 'preset' ? true : store.get().playing }), 'Move type');
  const presetSeg = el('div', { cls: 'seg grid' });
  const setPreset = segmented(presetSeg, PRESETS, p => motion({ preset: p }), 'Preset');
  const editSeg = el('div', { cls: 'seg' });
  const setEdit = segmented(editSeg, [{ value: 'start', label: 'Edit start' }, { value: 'end', label: 'Edit end' }] as Opt<'start' | 'end'>[],
    e => set({ editing: e, playing: false }), 'Edit camera position');
  const resetBtn = el('button', { type: 'button', cls: 'btn btn-quiet', textContent: 'Reset positions' });
  resetBtn.addEventListener('click', () => motion({ start: ZERO_POSE, end: ZERO_POSE }));
  const startEndBox = el('div', {}, editSeg, el('p', { cls: 'note', textContent: 'Drag the preview to place the camera, pinch or scroll to move closer. Shift-drag or the Orbit switch turns it.' }), el('div', { cls: 'row' }, resetBtn));
  const strength = slider('Strength', 0, 1, 0.01, pct, v => motion({ strength: v }));
  const duration = slider('Duration', 3, 15, 0.5, v => `${v} s`, v => motion({ durationSec: v }));
  const speed = slider('Speed', 1, 4, 1, v => `${v}×`, v => motion({ speed: v }));
  const speedNote = el('p', { cls: 'note' });
  const easeSeg = el('div', { cls: 'seg' });
  const setEase = segmented(easeSeg, [{ value: 'linear', label: 'Linear' }, { value: 'easeInOut', label: 'Ease' }, { value: 'smooth', label: 'Smooth' }] as Opt<EasingKind>[], e => motion({ easing: e }), 'Easing');
  const loopSeg = el('div', { cls: 'seg' });
  const setLoop = segmented(loopSeg, [{ value: 'off', label: 'One way' }, { value: 'pingpong', label: 'Round trip' }] as Opt<LoopMode>[], l => motion({ loop: l }), 'Loop');
  const loopNote = el('p', { cls: 'note', textContent: 'Orbit and Wiggle always loop seamlessly.' });
  panel.append(el('section', { cls: 'group' },
    el('h2', { textContent: 'Camera move' }), modeSeg, el('div', { cls: 'row' }), presetSeg, startEndBox,
    strength.row, duration.row, speed.row, speedNote,
    el('div', { cls: 'row' }, el('span', { cls: 'name', textContent: 'Easing' }), easeSeg),
    el('div', { cls: 'row' }, el('span', { cls: 'name', textContent: 'Loop' }), loopSeg), loopNote));

  // Depth
  const intensity = slider('Depth', 0, 1, 0.01, pct, v => motion({ depthIntensity: v }), 'depth-track');
  const focus = slider('Focus', 0, 1, 0.01, v => (v < 0.05 ? 'Far' : v > 0.95 ? 'Near' : pct(v)), v => motion({ focusDepth: v }), 'depth-track');
  const layersSeg = el('div', { cls: 'seg' });
  const setLayers = segmented(layersSeg, [{ value: 'auto', label: 'Auto' }, { value: 2, label: '2' }, { value: 3, label: '3' }] as Opt<LayerCount>[],
    c => set({ split: { ...store.get().split, count: c } }), 'Layers');
  const split = slider('Split at', 0.05, 0.95, 0.01, pct, v => set({ split: { ...store.get().split, splitDepth: v } }), 'depth-track');
  const autoSplit = el('input', { type: 'checkbox' });
  autoSplit.addEventListener('change', () => set({ split: { ...store.get().split, splitDepth: autoSplit.checked ? null : 0.5 } }));
  const depthFile = el('input', { type: 'file', accept: 'image/*', hidden: true });
  depthFile.addEventListener('change', () => { const f = depthFile.files?.[0]; if (f) actions.pickDepthFile(f); depthFile.value = ''; });
  const depthPick = el('label', { cls: 'btn btn-quiet', textContent: 'Use my own depth map' }, depthFile);
  const depthClear = el('button', { type: 'button', cls: 'link', textContent: 'Go back to automatic depth' });
  depthClear.addEventListener('click', () => set({ userDepth: undefined }));
  const invert = el('input', { type: 'checkbox' });
  invert.addEventListener('change', () => set({ userDepthInvert: invert.checked }));
  const ownBox = el('div', {}, el('label', { cls: 'check' }, invert, 'Invert (near is dark)'), el('div', {}, depthClear));
  panel.append(el('section', { cls: 'group' },
    el('h2', { textContent: 'Depth' }), intensity.row, focus.row,
    el('p', { cls: 'note', textContent: 'Tap the preview to keep that spot still.' }),
    el('div', { cls: 'row' }, el('span', { cls: 'name', textContent: 'Layers' }), layersSeg),
    el('div', { cls: 'row' }, el('label', { cls: 'check' }, autoSplit, 'Split automatically')), split.row,
    el('div', { cls: 'row' }, depthPick), ownBox));

  // Export
  const fpsSeg = el('div', { cls: 'seg' });
  const setFps = segmented(fpsSeg, [{ value: 30, label: '30 fps' }, { value: 60, label: '60 fps' }] as Opt<30 | 60>[], f => set({ fps: f }), 'Frame rate');
  const exportNote = el('p', { cls: 'note' });
  panel.append(el('section', { cls: 'group' }, el('h2', { textContent: 'Export' }), fpsSeg, exportNote));

  return (s: AppState) => {
    const m = s.motion;
    const startEnd = m.mode === 'startEnd';
    setFormat(s.aspect);
    fmtNote.textContent = `${ASPECTS[s.aspect].label}, ${ASPECTS[s.aspect].w} × ${ASPECTS[s.aspect].h}. Drag the preview to reframe.`;
    setMode(m.mode);
    presetSeg.hidden = startEnd;
    startEndBox.hidden = !startEnd;
    setPreset(m.preset);
    setEdit(s.editing);
    strength.row.hidden = startEnd;
    strength.set(m.strength);
    duration.set(m.durationSec);
    speed.set(m.speed);
    speedNote.textContent = m.speed > 1 ? `Plays the move ${m.speed} times in ${m.durationSec} s, so it still loops cleanly.` : 'Faster speeds repeat the move within the same clip.';
    setEase(m.easing);
    const closed = !startEnd && isClosedPath(m.preset);
    setLoop(m.loop, () => closed);
    loopNote.hidden = !closed;
    intensity.set(m.depthIntensity);
    focus.set(m.focusDepth);
    setLayers(s.split.count);
    autoSplit.checked = s.split.splitDepth === null;
    split.row.hidden = s.split.splitDepth === null;
    if (s.split.splitDepth !== null) split.set(s.split.splitDepth);
    ownBox.hidden = !s.userDepth;
    invert.checked = s.userDepthInvert;
    setFps(s.fps);
    exportNote.textContent = s.canExport
      ? `${m.durationSec} s MP4, ready for Instagram.`
      : "This browser can't export MP4. Try the latest Chrome, Edge or Safari.";
  };
}
