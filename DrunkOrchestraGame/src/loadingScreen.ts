/**
 * Drives the HTML loading screen in index.html. It is plain HTML (not PixiJS) so it
 * shows on the very first frame, before the renderer, fonts or camera are ready.
 *
 * Each piece of startup work registers a task with a weight; the bar shows the
 * weighted total and the text names whatever is still loading.
 */

interface LoadingTask {
  label: string;
  weight: number;
  progress: number; // 0..1
}

export interface LoadingScreen {
  /** Registers a task and returns a function that reports its progress (0..1). */
  addTask(label: string, weight: number): (progress: number) => void;
  /** Fades the screen out and removes it. */
  hide(): void;
}

export function createLoadingScreen(): LoadingScreen {
  const root = document.getElementById("loading-screen");
  const fill = root?.querySelector<HTMLElement>(".loading-bar-fill") ?? null;
  const percent = root?.querySelector<HTMLElement>(".loading-percent") ?? null;
  const status = root?.querySelector<HTMLElement>(".loading-status") ?? null;

  const tasks: LoadingTask[] = [];
  let failed = false;
  let hidden = false;

  const render = () => {
    if (!root || failed || hidden) return;
    const totalWeight = tasks.reduce((sum, t) => sum + t.weight, 0);
    const done = tasks.reduce((sum, t) => sum + t.weight * t.progress, 0);
    const ratio = totalWeight > 0 ? done / totalWeight : 0;
    const pct = Math.floor(ratio * 100);

    if (fill) fill.style.width = `${pct}%`;
    if (percent) percent.textContent = `${pct}%`;

    const pending = tasks.filter((t) => t.progress < 1).map((t) => t.label);
    if (status) status.textContent = pending.length > 0 ? `${pending.join(" · ")}...` : "Ready!";
  };

  // Startup errors would otherwise leave the bar stuck with no explanation.
  const showError = (reason: unknown) => {
    if (!root || hidden) return;
    failed = true;
    root.classList.add("failed");
    const message = reason instanceof Error ? reason.message : String(reason ?? "Unknown error");
    if (status) status.textContent = `Something went wrong while loading: ${message}`;
  };
  const onError = (e: ErrorEvent) => showError(e.error ?? e.message);
  const onRejection = (e: PromiseRejectionEvent) => showError(e.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);

  return {
    addTask(label, weight) {
      const task: LoadingTask = { label, weight, progress: 0 };
      tasks.push(task);
      render();
      return (progress: number) => {
        task.progress = Math.min(1, Math.max(task.progress, progress));
        render();
      };
    },

    hide() {
      if (hidden) return;
      tasks.forEach((t) => (t.progress = 1));
      render();
      hidden = true;
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      if (!root) return;
      root.classList.add("hidden");
      // Remove once the fade finishes (with a fallback in case transitionend never fires).
      const remove = () => root.remove();
      root.addEventListener("transitionend", remove, { once: true });
      setTimeout(remove, 1000);
    },
  };
}
