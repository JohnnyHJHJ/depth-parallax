import type { AppState, Store } from '../state';

/** Status line (busy/exporting with a thin fill bar) and the dismissable error banner. */
export function bindStatus(store: Store, onCancel: () => void): (s: AppState) => void {
  const status = document.getElementById('status')!;
  const fill = document.getElementById('status-fill')!;
  const text = document.getElementById('status-text')!;
  const cancel = document.getElementById('status-cancel')!;
  const banner = document.getElementById('banner')!;
  const bannerText = document.getElementById('banner-text')!;
  document.getElementById('banner-close')!.addEventListener('click', () => store.set({ error: undefined }));
  cancel.addEventListener('click', onCancel);

  return s => {
    const exporting = s.exporting !== undefined;
    const job = exporting ? { stage: 'Exporting MP4', fraction: s.exporting! } : s.busy;
    status.hidden = !job;
    cancel.hidden = !exporting;
    if (job) {
      text.textContent = `${job.stage}… ${Math.round(job.fraction * 100)}%`;
      fill.style.width = `${Math.round(job.fraction * 100)}%`;
    }
    banner.hidden = !s.error;
    bannerText.textContent = s.error ?? '';
  };
}
