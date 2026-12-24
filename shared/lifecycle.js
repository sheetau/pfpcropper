// Only one tool is mounted at a time. Bind global listeners and non-DOM
// resources to that tool; listeners on its own elements die with the subtree.
let lifetime = new AbortController();

export function pageSignal() {
  return lifetime.signal;
}

export function listen(target, type, handler, options) {
  target.addEventListener(type, handler, {
    ...(typeof options === "boolean" ? { capture: options } : options),
    signal: lifetime.signal,
  });
}

export function onLeave(dispose) {
  lifetime.signal.addEventListener("abort", dispose, { once: true });
}

export function watch(observer) {
  onLeave(() => observer.disconnect());
  return observer;
}

export function leavePage() {
  lifetime.abort();
  lifetime = new AbortController();
}
