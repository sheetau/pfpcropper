import { listen, pageSignal } from "../shared/lifecycle.js";
import { setupFilterCarousel } from "./filter-carousel.js";
import { applyFilter } from "./filter-lut.js";
import { loadFilters } from "./filter-library.js";
import { presets } from "./filter-presets.js";
import { setupLabelWheel } from "../shared/odometer.js";
import { previewPixels } from "./previews.js";
import { setupRangeControl } from "../shared/range-control.js";
import { stepRange, valueStep } from "../shared/range-steps.js";
import { isTyping } from "../shared/keyboard-shortcuts.js";

const STRENGTH_STOPS = [25, 50, 75];
const STRENGTH_SNAP_DISTANCE = 2;
const filterOrder = [null, ...presets.map(([name]) => name)];

export function setupFilterControls(drawCrop, syncPreviews, onChange) {
  const gallery = document.querySelector(".filter-gallery");
  const label = document.getElementById("filter-name");
  const setLabel = setupLabelWheel(label, filterOrder.map(name => name ?? "Original"));
  const slider = document.getElementById("filter-strength");
  const updateStrength = setupRangeControl(slider, "%", STRENGTH_STOPS);
  const retry = document.getElementById("filter-retry");
  const scratch = document.createElement("canvas");
  const ctx = scratch.getContext("2d", { willReadFrequently: true });
  const strengths = new Map();
  const painted = new Set();
  let library, loading = false, visible = false, selected = null;
  let source, result;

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

  // The selected tile uses the same composited image as the social previews.
  // Cache the other presets, rendering them only as they come into view.
  function paintTile(tile, index) {
    if (!source || tile === active || painted.has(tile)) return;
    const canvas = tile.firstElementChild;
    if (canvas.width !== source.width) canvas.width = canvas.height = source.width;
    if (index) applyFilter(source.data, result.data, library.get(filterOrder[index]));
    canvas.getContext("2d").putImageData(index ? result : source, 0, 0);
    painted.add(tile);
  }

  function preparePreviews(adjust) {
    if (!visible || !library || !gallery.clientHeight) return;
    const size = previewPixels(gallery.clientHeight);
    const canvas = active.firstElementChild;
    if (canvas.width !== size) canvas.width = canvas.height = size;

    if (source?.width !== size) {
      if (result?.width !== size) {
        scratch.width = scratch.height = size;
        result = ctx.createImageData(size, size);
      }
      drawCrop(ctx, size, size);
      source = ctx.getImageData(0, 0, size, size);
      painted.clear();
    }
    tiles.forEach((tile, index) => {
      if (!tile.hidden) paintTile(tile, index);
    });
    // A full-strength preview can stay in the strip after it leaves the center.
    if (!adjust && (strengths.get(selected) ?? 100) === 100) painted.add(active);
    else painted.delete(active);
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

  let usingKeyboard = false;
  slider.addEventListener("keydown", () => { usingKeyboard = true; });
  slider.addEventListener("pointerdown", () => { usingKeyboard = false; });
  slider.addEventListener("input", event => {
    if (!selected) return;
    if (!event.detail?.source && !usingKeyboard) {
      const stop = STRENGTH_STOPS.find(value => Math.abs(value - slider.valueAsNumber) <= STRENGTH_SNAP_DISTANCE);
      if (stop !== undefined) slider.valueAsNumber = stop;
    }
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
    },
    invalidate() {
      source = null;
    },
    reset() {
      selected = null;
      strengths.clear();
      align(0, true);
      updateSelection();
    },
  };
}
