import { listen, onLeave, pageSignal } from "../shared/lifecycle.js";
import { setupFilterCarousel } from "./filter-carousel.js";
import { applyFilter } from "./filter-lut.js";
import { loadFilters } from "./filter-library.js";
import { presets } from "./filter-presets.js";
import { setupLabelWheel } from "../shared/odometer.js";
import { previewPixels } from "./previews.js";
import { setupRangeControl } from "../shared/range-control.js";
import { stepRange, valueStep } from "../shared/range-steps.js";
import { isTyping } from "../shared/keyboard-shortcuts.js";

const REFINE_DELAY_MS = 100;
const STRENGTH_STOPS = [25, 50, 75];
const STRENGTH_SNAP_DISTANCE = 2;
const filterOrder = [null, ...presets.map(([name]) => name)];

export function setupFilterControls(drawCrop, syncPreviews, onChange) {
  const gallery = document.querySelector(".filter-gallery");
  const label = document.getElementById("filter-name");
  const setLabel = setupLabelWheel(label, filterOrder.map(name => name ?? "Original"));
  const slider = document.getElementById("filter-strength");
  const updateStrength = setupRangeControl(slider, "%", STRENGTH_STOPS, STRENGTH_SNAP_DISTANCE);
  const retry = document.getElementById("filter-retry");
  const scratch = document.createElement("canvas");
  const ctx = scratch.getContext("2d", { willReadFrequently: true });
  const strengths = new Map();
  const painted = new Set();
  let library, loading = false, visible = false, selected = null;
  let source, adjusted, base, result, lastAdjustment, refineTimer;

  const tiles = filterOrder.map((name, index) => {
    const tile = document.createElement("span");
    tile.className = "filter-tile preview-tile";
    tile.append(document.createElement("canvas"));
    tile.id = "filter-option-" + index;
    tile.setAttribute("role", "option");
    tile.setAttribute("aria-label", name ?? "Original");
    tile.setAttribute("aria-selected", String(index === 0));
    gallery.append(tile);
    return tile;
  });
  let active = tiles[0];
  gallery.setAttribute("aria-activedescendant", active.id);
  const align = setupFilterCarousel(gallery, tiles, { select, paintTile, syncPreviews });

  // The active tile comes from the main preview. Other presets share a
  // color-adjusted crop and are rendered only as they come into view.
  function paintTile(tile, index) {
    if (!base || tile === active || painted.has(tile)) return;
    const canvas = tile.firstElementChild;
    if (canvas.width !== base.width) canvas.width = canvas.height = base.width;
    if (index) applyFilter(base.data, result.data, library.get(filterOrder[index]));
    canvas.getContext("2d").putImageData(index ? result : base, 0, 0);
    painted.add(tile);
  }

  function paintAlternatives(size, adjust) {
    if (source?.width !== size) {
      if (result?.width !== size) {
        scratch.width = scratch.height = size;
        result = ctx.createImageData(size, size);
        adjusted = null;
      }
      drawCrop(ctx, size, size);
      source = ctx.getImageData(0, 0, size, size);
      base = null;
    }
    if (!base || adjust !== lastAdjustment) {
      base = source;
      if (adjust) {
        adjusted ??= ctx.createImageData(size, size);
        adjust(source.data, adjusted.data);
        base = adjusted;
      }
      lastAdjustment = adjust;
      painted.clear();
    }
    tiles.forEach((tile, index) => {
      if (!tile.hidden) paintTile(tile, index);
    });
    // The main preview uses a different sampling resolution and strength.
    // Repaint the outgoing tile once when it rejoins the other presets.
    painted.delete(active);
  }

  function stopRefining() {
    clearTimeout(refineTimer);
    refineTimer = null;
  }
  onLeave(stopRefining);

  function preparePreviews(adjust) {
    if (!visible || !library) return;
    const side = gallery.clientHeight;
    if (!side) return;
    const size = previewPixels(side);
    const canvas = active.firstElementChild;
    if (canvas.width !== size) canvas.width = canvas.height = size;

    // During color edits, update the surrounding tiles at one pixel per
    // CSS pixel. Restore supersampling once, after the last change.
    if (source && adjust !== lastAdjustment && size > side) {
      clearTimeout(refineTimer);
      refineTimer = setTimeout(() => {
        refineTimer = null;
        const height = gallery.clientHeight;
        if (height) paintAlternatives(previewPixels(height), lastAdjustment);
      }, REFINE_DELAY_MS);
    }
    paintAlternatives(refineTimer ? side : size, adjust);
    gallery.removeAttribute("aria-busy");
    return canvas;
  }

  function updateSelection(edit) {
    const index = filterOrder.indexOf(selected);
    if (active !== tiles[index]) {
      active.setAttribute("aria-selected", "false");
      active = tiles[index];
      active.setAttribute("aria-selected", "true");
      gallery.setAttribute("aria-activedescendant", active.id);
      setLabel(index);
    }
    const strength = strengths.get(selected) ?? 100;
    slider.disabled = !selected;
    if (selected && slider.valueAsNumber !== strength) {
      slider.value = strength;
      updateStrength();
    }
    onChange(library?.get(selected) ?? null, strength, edit);
    if (selected && !library) ensureLibrary();
  }

  function select(index, edit) {
    if (selected === filterOrder[index]) return;
    selected = filterOrder[index];
    updateSelection(edit);
  }

  function cycle(direction) {
    const index = filterOrder.indexOf(selected) + direction;
    if (index < 0 || index >= filterOrder.length) return;
    align(index, !visible);
    select(index, "cycle-filter");
  }

  slider.addEventListener("input", () => {
    if (!selected) return;
    const strength = slider.valueAsNumber;
    if (strengths.get(selected) === strength) return;
    strengths.set(selected, strength);
    updateStrength();
    onChange(library?.get(selected) ?? null, strength, "strength-" + selected);
  });
  listen(window, "keydown", event => {
    if (!visible || !selected || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || isTyping(event)) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const direction = event.key === "ArrowLeft" ? -1 : 1;
    stepRange(slider, direction * valueStep(event.shiftKey), "keyboard");
  });

  async function ensureLibrary() {
    if (library || loading) return;
    loading = true;
    retry.hidden = true;
    gallery.inert = true;
    gallery.setAttribute("aria-busy", "true");
    try {
      library = await loadFilters(pageSignal());
      gallery.inert = false;
      updateSelection();
    } catch {
      gallery.removeAttribute("aria-busy");
      retry.hidden = false;
    } finally {
      loading = false;
    }
  }

  retry.addEventListener("click", ensureLibrary);
  return {
    cycle,
    preparePreviews,
    snapshot() { return { selected, strengths: [...strengths] }; },
    restore(snapshot) {
      strengths.clear();
      for (const [name, value] of snapshot.strengths) strengths.set(name, value);
      selected = snapshot.selected;
      align(filterOrder.indexOf(selected), !visible);
      updateSelection();
    },
    setVisible(value) {
      visible = value;
      align(filterOrder.indexOf(selected), true);
      if (visible) ensureLibrary();
      else stopRefining();
    },
    invalidate() {
      stopRefining();
      source = base = null;
    },
    reset() {
      selected = null;
      strengths.clear();
      align(0, true);
      updateSelection();
    },
  };
}
