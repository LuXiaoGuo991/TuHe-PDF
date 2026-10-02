/** Expose the tool's live task state to its same-origin workbench. */
export function registerToolTask(hasTask: () => boolean): void {
  Object.defineProperty(window, '__tuheBusy', {
    configurable: true,
    get: hasTask,
  });
}
