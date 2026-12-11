/** Run primary; if it throws (e.g. a WebGPU failure), log it and run fallback instead. */
export async function withFallback<T>(primary: () => Promise<T>, fallback: () => Promise<T>): Promise<T> {
  try {
    return await primary();
  } catch (e) {
    console.warn('Falling back after error:', e);
    return fallback();
  }
}
