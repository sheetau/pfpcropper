import { onLeave, pageSignal } from "./lifecycle.js";
import { setupTitleInput } from "./title-input.js";

// Only the upper edge of the preview can light the title. The rim samples
// 18px outside the glass with a 14px Gaussian on a 4px grid.
const reach = 18 + 3 * 14;
const cell = 4;
const lightGap = 20;

function previewLight(scene, bar, preview, paint) {
  const strip = document.createElement("canvas");
  strip.className = "title-light";
  strip.setAttribute("aria-hidden", "true");
  scene.root.prepend(strip);
  const ctx = strip.getContext("2d");
  let width, pending, last = 0;

  function update() {
    pending = false;
    if (!width || scene.error) return;
    last = performance.now();
    ctx.clearRect(0, 0, strip.width, strip.height);
    ctx.save();
    ctx.scale(1 / cell, 1 / cell);
    paint(ctx, width);
    ctx.restore();
    scene.invalidate(strip);
  }

  function schedule() {
    if (pending || !width || scene.error) return;
    // Coalesce continuous pans and slider edits, including the final pose.
    pending = setTimeout(update, Math.max(0, last + 1000 / 15 - performance.now()));
  }

  const observer = new ResizeObserver(() => {
    const title = bar.getBoundingClientRect();
    const area = preview.getBoundingClientRect();
    const root = scene.root.getBoundingClientRect();
    const height = title.bottom + reach - area.top;
    width = height > 0 ? area.width : 0;
    strip.hidden = !width;
    if (!width) return;
    strip.width = Math.ceil(Math.min(width, title.right + reach - area.left) / cell);
    strip.height = Math.ceil(height / cell);
    strip.style.width = strip.width * cell + "px";
    strip.style.height = strip.height * cell + "px";
    strip.style.left = area.left - root.left + "px";
    // Bring only the lighting sample closer. Keep the same pixels and cadence.
    strip.style.top = Math.min(area.top, title.bottom + lightGap) - root.top + "px";
    schedule();
  });
  for (const element of [scene.root, bar, preview]) observer.observe(element);
  onLeave(() => {
    observer.disconnect();
    clearTimeout(pending);
    strip.remove();
  });
  return schedule;
}

const lightweight = matchMedia("(hover: none), (pointer: coarse)").matches;
let title;
export const glassScene = lightweight ? null : import("./glass.js").then(({ createScene, setupTitle }) => {
  const scene = createScene(document.getElementById("glass-root"));
  title = setupTitle(scene, document.querySelector(".page-title-group"));
  return scene;
});

if (lightweight) {
  const input = setupTitleInput(document.querySelector(".page-title-group"));
  title = {
    cancel: input.cancel,
    update: () => input.select([...document.querySelectorAll(".page-title-group a")]
      .findIndex(link => link.hasAttribute("aria-current"))),
  };
}

window.addEventListener("keydown", event => {
  if (event.key === "Escape" && title?.cancel()) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}, true);

export function prepareTitle() {
  title?.prepare?.();
}

export function updateTitle() {
  title?.update();
}

export function setupToolTitle(preview, paint) {
  if (!glassScene) return;
  const signal = pageSignal();
  let refresh;
  glassScene.then(scene => {
    if (!signal.aborted) refresh = previewLight(scene, document.querySelector(".page-title-group"), preview, paint);
  });
  return () => refresh?.();
}
