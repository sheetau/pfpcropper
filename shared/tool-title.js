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
  let width, pending = false, last = 0;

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
    pending = true;
    // Coalesce continuous pans and slider edits, including the final pose.
    setTimeout(update, Math.max(0, last + 1000 / 15 - performance.now()));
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
  return schedule;
}

export function setupToolTitle(preview, paint) {
  const bar = document.querySelector(".page-title-group");
  let cancel, refresh;
  window.addEventListener("keydown", event => {
    if (event.key === "Escape" && cancel?.()) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
  if (matchMedia("(hover: none), (pointer: coarse)").matches) {
    cancel = setupTitleInput(bar);
    return;
  }
  import("./glass.js").then(({ createScene, setupTitle }) => {
    const scene = createScene(document.querySelector(".header-row"));
    cancel = setupTitle(scene, bar);
    refresh = previewLight(scene, bar, preview, paint);
  });
  return () => refresh?.();
}
