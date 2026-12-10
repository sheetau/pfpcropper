import Lenis from "./vendor/lenis.mjs";
import { applyFilter } from "./filter-lut.js";
import { loadFilters } from "./filter-library.js";
import { presets } from "./filter-presets.js";
import { valueStep } from "../shared/range-steps.js";
import { isTyping } from "../shared/keyboard-shortcuts.js";

// Sample the decay toward a point just past the wheel target. A short runout
// leaves a gentle finish without stretching the last pixel across many frames.
const WHEEL_RUNOUT_PX = 7;
const filterOrder = [null, ...presets.map(([name]) => name)];

function setWheelTiming(scroller, target) {
  const { options, limit, animatedScroll } = scroller;
  const end = Math.max(0, Math.min(target, limit));
  const distance = Math.abs(end - animatedScroll);
  if (distance === 0) {
    options.duration = undefined;
    options.easing = undefined;
    return;
  }

  // Lenis damps the remaining distance by exp(-60 * lerp * seconds).
  // Normalize the portion of that curve up to the target to the interval [0, 1].
  const decay = Math.log1p(distance / WHEEL_RUNOUT_PX);
  const endProgress = distance / (distance + WHEEL_RUNOUT_PX);
  options.duration = decay / (60 * options.lerp);
  options.easing = progress => -Math.expm1(-decay * progress) / endProgress;
}

export function setupFilterControls(drawCrop, onChange) {
  const gallery = document.querySelector(".filter-gallery");
  const retry = document.getElementById("filter-retry");
  const scratch = document.createElement("canvas");
  const ctx = scratch.getContext("2d", { willReadFrequently: true });
  const strengths = new Map();
  const tiles = new Map();
  let library, loading = false, visible = false, selected = null;
  let scroller, source, result, frame, gesture, suppressClick = false;

  function revealSelection() {
    const button = tiles.get(selected)?.button;
    if (!visible || !button) return;
    const tile = button.getBoundingClientRect();
    const view = gallery.getBoundingClientRect();
    const delta = Math.min(0, tile.left - view.left) + Math.max(0, tile.right - view.right);
    if (delta) scroller.scrollTo(gallery.scrollLeft + delta, { immediate: true });
  }

  function cycle(direction) {
    const index = filterOrder.indexOf(selected);
    selected = filterOrder[(index + direction + filterOrder.length) % filterOrder.length];
    updateSelection("cycle-filter");
    revealSelection();
  }

  function schedule() {
    if (visible && !frame) frame = requestAnimationFrame(paint);
  }

  function paint() {
    frame = 0;
    if (!visible || !tiles.size) return;
    const view = gallery.getBoundingClientRect();
    const side = tiles.values().next().value.button.offsetWidth;
    const size = Math.round(side * Math.min(2, devicePixelRatio));
    if (!size) return;
    if (result?.width !== size) {
      scratch.width = scratch.height = size;
      result = ctx.createImageData(size, size);
      source = null;
    }
    if (!source) {
      drawCrop(ctx, size, size);
      source = ctx.getImageData(0, 0, size, size);
    }
    for (const [name, tile] of tiles) {
      if (tile.source === source) continue;
      const box = tile.button.getBoundingClientRect();
      if (box.right <= view.left || box.left >= view.right) continue;
      applyFilter(source.data, result.data, library.get(name));
      if (tile.canvas.width !== size) tile.canvas.width = tile.canvas.height = size;
      tile.ctx.putImageData(result, 0, 0);
      tile.source = source;
    }
  }

  function updateSelection(edit) {
    for (const [name, tile] of tiles) {
      const strength = strengths.get(name) ?? 100;
      const pressed = name === selected;
      if (tile.pressed !== pressed) {
        tile.button.setAttribute("aria-pressed", String(pressed));
        if (pressed) tile.button.setAttribute("aria-describedby", tile.amount.id);
        else tile.button.removeAttribute("aria-describedby");
        tile.pressed = pressed;
      }
      if (tile.strength !== strength) {
        tile.amount.textContent = strength + "%";
        tile.strength = strength;
      }
    }
    onChange(library?.get(selected) ?? null, strengths.get(selected) ?? 100, edit);
    if (selected && !library) ensureLibrary();
  }

  function setStrength(name, value) {
    value = Math.max(0, Math.min(100, Math.round(value)));
    if (name === selected && value === (strengths.get(name) ?? 100)) return;
    strengths.set(name, value);
    selected = name;
    updateSelection("strength-" + name);
  }

  function showTiles() {
    for (const name of library.keys()) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "filter-tile";
      button.dataset.preset = name;
      button.dataset.tooltip = name + " · Strength (Shift for 1)";
      button.dataset.keys = "← / →";
      button.setAttribute("aria-label", name);
      const canvas = document.createElement("canvas");
      canvas.setAttribute("aria-hidden", "true");
      const overlay = document.createElement("span");
      overlay.className = "filter-overlay";
      const label = document.createElement("span");
      label.textContent = name;
      const amount = document.createElement("span");
      amount.className = "filter-strength";
      amount.id = "filter-strength-" + name;
      overlay.append(label, amount);
      button.append(canvas, overlay);
      gallery.append(button);
      tiles.set(name, { button, canvas, amount, ctx: canvas.getContext("2d"), source: null });
    }
    updateEdgeFades();
    scroller?.resize();
    updateSelection();
    revealSelection();
    schedule();
  }

  gallery.addEventListener("click", event => {
    const tile = event.target.closest(".filter-tile");
    if (!tile || (suppressClick && event.detail)) return;
    selected = selected === tile.dataset.preset ? null : tile.dataset.preset;
    updateSelection("select");
  });
  window.addEventListener("keydown", event => {
    if (!visible || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || isTyping(event)) return;
    const focused = event.target.closest?.(".filter-tile")?.dataset.preset;
    const name = focused || selected;
    const arrow = event.key === "ArrowLeft" || event.key === "ArrowRight";
    if (!name || !(arrow || focused && (event.key === "Home" || event.key === "End"))) return;
    event.preventDefault();
    const step = valueStep(event.shiftKey) * (event.key === "ArrowLeft" ? -1 : 1);
    setStrength(name, event.key === "Home" ? 0 : event.key === "End" ? 100 : (strengths.get(name) ?? 100) + step);
  });
  gallery.addEventListener("pointerdown", event => {
    const tile = event.target.closest(".filter-tile");
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    if (!tile) return;
    const name = tile.dataset.preset;
    // Unselected tiles leave touch swipes to native horizontal scrolling.
    if (event.pointerType === "touch" && selected !== name) return;
    gesture = { id: event.pointerId, x: event.clientX, name, width: tile.offsetWidth, start: strengths.get(name) ?? 100 };
    tile.setPointerCapture(event.pointerId);
  });
  gallery.addEventListener("pointermove", event => {
    if (event.pointerId !== gesture?.id) return;
    const dx = event.clientX - gesture.x;
    if (!suppressClick && Math.abs(dx) < 4) return;
    suppressClick = true;
    setStrength(gesture.name, gesture.start + 100 * dx / gesture.width);
  });
  gallery.addEventListener("lostpointercapture", event => {
    if (event.pointerId === gesture?.id) gesture = null;
  });
  function createScroller() {
    return new Lenis({
      wrapper: gallery,
      content: gallery,
      orientation: "horizontal",
      gestureOrientation: "both",
      autoRaf: true,
      autoResize: false,
      lerp: 0.1,
      wheelMultiplier: 0.75,
      smoothWheel: true,
      syncTouch: false,
      respectReducedMotion: true,
      virtualScroll: ({ deltaX, deltaY, event }) => {
        if (event.shiftKey || event.ctrlKey) return false;
        if (event.type !== "wheel") return true;
        // Let the page take over once the gallery has reached the wheel's edge.
        const delta = Math.abs(deltaY) > Math.abs(deltaX) ? deltaY : deltaX;
        if (delta > 0 ? gallery.scrollLeft >= scroller.limit - 0.5 : gallery.scrollLeft <= 0.5) return false;
        setWheelTiming(scroller, scroller.targetScroll + delta);
        return true;
      },
    });
  }

  function updateEdgeFades() {
    const left = gallery.scrollLeft;
    const right = gallery.scrollWidth - gallery.clientWidth - left;
    // Layout widths are rounded to CSS pixels; discard subpixel residue at the ends.
    gallery.style.setProperty("--overflow-left", (left < 1 ? 0 : left) + "px");
    gallery.style.setProperty("--overflow-right", (right < 1 ? 0 : right) + "px");
  }

  gallery.addEventListener("scroll", () => {
    updateEdgeFades();
    schedule();
  }, { passive: true });
  new ResizeObserver(() => {
    updateEdgeFades();
    scroller?.resize();
    schedule();
  }).observe(gallery);

  async function ensureLibrary() {
    if (library || loading) return;
    loading = true;
    retry.hidden = true;
    gallery.setAttribute("aria-busy", "true");
    try {
      library = await loadFilters();
      showTiles();
    } catch {
      retry.hidden = false;
    } finally {
      loading = false;
      gallery.removeAttribute("aria-busy");
    }
  }

  retry.addEventListener("click", ensureLibrary);
  return {
    cycle,
    snapshot() { return { selected, strengths: [...strengths] }; },
    restore(snapshot) {
      strengths.clear();
      for (const [name, value] of snapshot.strengths) strengths.set(name, value);
      selected = snapshot.selected;
      updateSelection();
      revealSelection();
    },
    setVisible(value) {
      visible = value;
      if (visible) {
        scroller ??= createScroller();
        scroller.resize();
        revealSelection();
        ensureLibrary();
      } else {
        scroller?.destroy();
        scroller = null;
      }
      schedule();
    },
    invalidate() {
      source = null;
      // Release the old shared thumbnail pixels, including for offscreen tiles.
      for (const tile of tiles.values()) tile.source = null;
      schedule();
    },
    reset() {
      selected = null;
      strengths.clear();
      updateSelection();
    },
  };
}
