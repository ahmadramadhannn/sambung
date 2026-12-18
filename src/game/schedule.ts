/** Yields to the event loop so long startup builds can be sliced across tasks. */
export function yieldToMain(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (scheduler?.yield) return scheduler.yield();
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export interface Slicer {
  due(): boolean;
  wait(): Promise<void>;
}

export function createSlicer(budgetMs = 12): Slicer {
  let last = performance.now();
  return {
    due: () => performance.now() - last >= budgetMs,
    wait: async () => {
      await yieldToMain();
      last = performance.now();
    },
  };
}
