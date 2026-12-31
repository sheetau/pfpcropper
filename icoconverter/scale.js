import { listen, onLeave } from "../shared/lifecycle.js";
import { setupRangeControl } from "../shared/range-control.js";
import { GUIDE_HOLD_MS } from "../shared/snap-guides.js";

// Cover is 100%. The most distant visible corner of a pixel determines
// the diameter needed to enclose the artwork without moving its center.
function circleScale(img) {
  const { naturalWidth: w, naturalHeight: h } = img;
  const canvas = document.createElement("canvas");
  const factor = 1024 / Math.max(w, h);
  const width = canvas.width = Math.max(1, Math.round(w * factor));
  const height = canvas.height = Math.max(1, Math.round(h * factor));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  // Enlarging a small PNG with interpolation adds a translucent fringe
  // outside its original pixels and makes the measured circle too large.
  ctx.imageSmoothingEnabled = factor < 1;
  ctx.drawImage(img, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  canvas.width = 0;
  let radius2 = 0;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4 + 3;
    // Only the outermost nontransparent pixel on either side can win.
    for (let x = 0; x < width / 2; x++) {
      if (!data[row + x * 4] && !data[row + (width - 1 - x) * 4]) continue;
      const dx = (width / 2 - x) * w / width;
      const dy = Math.max(height / 2 - y, y + 1 - height / 2) * h / height;
      radius2 = Math.max(radius2, dx * dx + dy * dy);
      break;
    }
  }
  if (!radius2) return null;
  const diameter = 2 * Math.sqrt(radius2);
  const side = Math.min(w, h);
  // The edge pixels of a true circle straddle its mathematical outline.
  return Math.abs(diameter - side) <= 3 / factor ? 100 : 100 * side / diameter;
}

export function getScaleTargets(img) {
  const { naturalWidth: w, naturalHeight: h } = img;
  const side = 100 * Math.min(w, h);
  const x = side / w, y = side / h;
  return { contain: Math.min(x, y), cover: 100, circle: circleScale(img), x, y };
}

export function setupScale(tile, onChange) {
  const input = document.getElementById("scale-range");
  const buttons = document.getElementById("fit");
  const guides = document.getElementById("scale-guides");
  tile.append(guides);
  const lines = guides.querySelectorAll("[data-snap]");
  const update = setupRangeControl(input, "%", undefined, raw => snapScale(raw, false));
  let targets, stops, value, dragging, timer;

  onLeave(() => clearTimeout(timer));

  function showGuides(target) {
    clearTimeout(timer);
    guides.classList.toggle("has-circle", target === "circle");
    const edges = target === "contain" || target === "cover";
    for (const line of lines) {
      line.classList.toggle("has-x", edges && targets[target] === targets.x);
      line.classList.toggle("has-y", edges && targets[target] === targets.y);
    }
    if (target && !dragging) timer = setTimeout(showGuides, GUIDE_HOLD_MS);
  }

  function snapTarget(next) {
    if (next === targets.cover) return "cover";
    if (next === targets.circle) return "circle";
    if (next === targets.contain) return "contain";
  }

  function apply(next, target = snapTarget(next), merge = true) {
    input.value = next;
    update();
    showGuides(target);
    if (next === value) return;
    value = next;
    onChange(merge);
  }

  function jump(target) {
    apply(targets[target], target, false);
  }

  buttons.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (button) jump(button.dataset.fit);
  });
  input.addEventListener("dblclick", () => jump("contain"));
  input.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    dragging = true;
    showGuides(snapTarget(value));
  });
  function release() {
    if (!dragging) return;
    dragging = false;
    timer = setTimeout(showGuides, GUIDE_HOLD_MS);
  }
  listen(window, "pointerup", release, true);
  listen(window, "pointercancel", release, true);
  listen(window, "blur", release);
  input.addEventListener("dragcancel", release);

  function snapScale(raw, discrete) {
    // Pointer tolerance stays constant on screen. Discrete steps stop at a
    // crossed target once, so arrows and the wheel can always move past it.
    const tolerance = 5 * (input.max - input.min) / input.clientWidth;
    let distance = Infinity, next;
    for (const stop of stops) {
      const delta = Math.abs(raw - stop);
      if (discrete) {
        if (stop === value || (value - stop) * (raw - stop) > 0) continue;
      } else if (delta > tolerance) continue;
      if (delta >= distance) continue;
      distance = delta;
      next = stop;
    }
    return next ?? raw;
  }

  input.addEventListener("input", event => {
    const raw = input.valueAsNumber;
    const next = event.detail?.source ? snapScale(raw, true) : raw;
    apply(stops.includes(next) ? next : Math.max(Number(input.min), Math.round(next * 10) / 10));
  });

  function reset(nextTargets, saved) {
    dragging = false;
    showGuides();
    targets = nextTargets;
    buttons.disabled = !targets;
    input.disabled = !targets;
    input.parentElement.hidden = !targets;
    if (!targets) {
      value = undefined;
      return;
    }
    const { contain, circle } = targets;
    buttons.querySelector('[data-fit="circle"]').disabled = !circle;
    // Allow half the fitted size even for panoramas. An inset logo can
    // need more than 100% to reach the circular guide.
    input.min = contain / 2;
    input.max = Math.max(100, circle);
    stops = [contain / 2, contain, circle, 100, 87.5, 75, 62.5, 50, 37.5, 25, 12.5]
      .filter(stop => stop >= Number(input.min));
    value = saved ?? contain;
    input.value = value;
    update(stops);
  }

  return {
    get value() { return value; },
    reset,
    restore(next) {
      dragging = false;
      apply(next);
    },
  };
}
