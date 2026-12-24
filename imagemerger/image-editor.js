import { listen, onLeave } from "../shared/lifecycle.js";
import { zoomStep } from "../shared/range-steps.js";
import { DRAG_SNAP_DISTANCE, GUIDE_HOLD_MS, setupSnapGuides } from "../shared/snap-guides.js";
import { pixelRect } from "./layout.js";
import { setElementRect } from "./placement-controls.js";
import { MAX_ZOOM } from "./viewport.js";
import { coverScale, fullCrop, moveCrop, resizeCrop, rotateCrop, setCropRatio, zoomCrop } from "./image-crop.js";

const directions = { w: [0, -1], a: [-1, 0], s: [0, 1], d: [1, 0] };
const shortcuts = { k: "crop", c: "center", r: "rotate", h: "flip-h", v: "flip-v", "0": "reset", o: "replace", delete: "delete" };

export function setupImageEditor({
  state, workspace, mediaStrip, edit, remove, replace, duplicate, dismiss,
  stopMotion, updateAutoScroll, stopAutoScroll, getResizeDistance, selectionChanged, captureState,
}) {
  const editor = document.getElementById("image-editor");
  const selection = document.getElementById("image-selection");
  const setSnaps = setupSnapGuides(selection);
  const actions = document.getElementById("image-actions");
  const ratios = document.getElementById("crop-ratios");
  const button = action => actions.querySelector(`[data-action="${action}"]`);
  const cropButton = button("crop");
  const zoomIn = button("zoom-in"), zoomOut = button("zoom-out");
  let image, frame, rect, drag, toolbar, centerTimer;

  function setMenu(open) {
    ratios.inert = !open;
    cropButton.setAttribute("aria-expanded", String(open));
  }

  listen(document, "click", event => {
    if (!ratios.inert && !actions.contains(event.target)) setMenu(false);
  });

  onLeave(clearCenterGuides);

  function clearCenterGuides() {
    if (!centerTimer) return;
    clearTimeout(centerTimer);
    centerTimer = null;
    setSnaps();
  }

  function cancelDrag() {
    clearCenterGuides();
    if (!drag) return;
    stopAutoScroll("resize");
    const { target, pointerId } = drag;
    drag = null;
    setSnaps();
    if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
  }

  function clear() {
    if (!image) return;
    cancelDrag();
    dismiss(editor);
    setMenu(false);
    frame?.removeAttribute("aria-pressed");
    editor.inert = true;
    editor.hidden = true;
    image = frame = toolbar = null;
    selectionChanged(false);
  }

  function crop() {
    return state.crops.get(image) ?? fullCrop(image);
  }

  function updateZoom() {
    const scale = coverScale(image, crop());
    zoomOut.disabled = scale <= 1 + 1e-7;
    zoomIn.disabled = scale >= MAX_ZOOM - 1e-7;
  }

  function position() {
    if (!image) return;
    const index = state.images.indexOf(image);
    if (index < 0 || state.readingMode || document.fullscreenElement) return clear();
    if (frame !== mediaStrip.children[index]) {
      frame = mediaStrip.children[index];
      frame.setAttribute("aria-pressed", "true");
    }
    const dpr = window.devicePixelRatio;
    const box = pixelRect(state.layout.items[index], state.zoom * dpr);
    rect = {
      left: (Math.round(state.translateX * dpr) + box.x) / dpr,
      top: (Math.round(state.translateY * dpr) + box.y) / dpr,
      width: box.width / dpr, height: box.height / dpr,
    };
    const right = rect.left + rect.width;
    if (right <= 0 || rect.top + rect.height <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) return clear();
    if (!toolbar) {
      // A second selection can arrive before the old toolbar has faded out.
      // Finish the exit at its old position before placing the new one.
      if (editor.hidden) {
        for (const transition of actions.getAnimations()) {
          if (transition.transitionProperty === "opacity") transition.finish();
        }
      }
      editor.inert = false;
      editor.hidden = false;
      actions.style.maxHeight = "";
      const gap = parseFloat(getComputedStyle(editor).columnGap);
      const header = [...document.querySelectorAll(".app-header > *")].map(node => node.getBoundingClientRect());
      const nav = document.getElementById("navigator").getBoundingClientRect();
      const menuWidth = ratios.offsetWidth + 2 * parseFloat(getComputedStyle(ratios).marginInlineStart);
      toolbar = { gap, width: actions.offsetWidth, height: actions.offsetHeight, menuWidth, header, nav };
    }
    setElementRect(selection, rect);
    const { gap, width, height, menuWidth, header, nav } = toolbar;
    let left = right + gap;
    if (left + width + gap > innerWidth) {
      left = rect.left >= width + 2 * gap ? rect.left - gap - width : Math.min(innerWidth, right) - gap - width;
    }
    left = Math.max(gap, left);
    const overlaps = box => left < box.right + gap && left + width > box.left - gap;
    let minTop = gap;
    for (const box of header) {
      if (!overlaps(box)) continue;
      // In landscape, leave the header accessible even when the bar cannot fit below it.
      if (box.bottom + height + 2 * gap > innerHeight && box.right + width + 2 * gap <= innerWidth) {
        left = box.right + gap;
      } else {
        minTop = Math.max(minTop, box.bottom + gap);
      }
    }
    const bottom = (nav.width && overlaps(nav) ? nav.top : innerHeight) - gap;
    actions.style.maxHeight = (bottom - minTop) + "px";
    actions.style.left = left + "px";
    actions.style.top = Math.max(minTop, Math.min(rect.top, bottom - height)) + "px";
    actions.classList.toggle("is-near-right", left + width + menuWidth > innerWidth);
    updateZoom();
  }

  function select(next) {
    if (image === next) return;
    clear();
    stopMotion();
    dismiss(mediaStrip);
    image = next;
    selectionChanged(true);
    position();
  }

  function change(next, key, merge = false, anchor) {
    clearCenterGuides();
    edit(image, next, key, merge, anchor);
    if (image) updateZoom();
  }

  actions.addEventListener("click", event => {
    const target = event.target.closest("button");
    if (!image || !target) return;
    const { action, ratio } = target.dataset;
    if (action === "crop") return setMenu(ratios.inert);
    setMenu(false);
    const current = crop();
    if (ratio) {
      const [w, h] = ratio.split(":").map(Number);
      const aspect = ratio === "Original" ? image.width / image.height : w / h;
      change(setCropRatio(image, current, aspect), "crop");
      cropButton.focus({ preventScroll: true });
      return;
    }
    switch (action) {
      case "delete": return remove(state.images.indexOf(image));
      case "replace": return replace(state.images.indexOf(image));
      case "duplicate": return duplicate(state.images.indexOf(image));
      case "reset": return change(null, action);
      case "center":
        change({ ...current, localOffsetX: 0, localOffsetY: 0 }, action);
        setSnaps({ x: 0, y: 0 });
        centerTimer = setTimeout(clearCenterGuides, GUIDE_HOLD_MS);
        return;
      case "rotate": return change(rotateCrop(image, current, event.shiftKey ? -1 : 1), action);
      case "flip-h": return change({ ...current, flipX: -current.flipX }, action);
      case "flip-v": return change({ ...current, flipY: -current.flipY }, action);
      case "zoom-in":
      case "zoom-out": return stepZoom(action === "zoom-in" ? 1 : -1, event.shiftKey);
    }
  });

  function stepZoom(direction, fine) {
    const current = crop();
    const step = direction * zoomStep(fine) / 100;
    change(zoomCrop(image, current, 1 + step / coverScale(image, current)), "zoom", true);
  }

  function shortcut(event, key) {
    if (!image || drag) return false;
    if (event.ctrlKey || event.metaKey) {
      if (event.shiftKey || key !== "d") return false;
      if (!event.repeat) button("duplicate").click();
    } else if (key === "z" || key === "x") {
      stepZoom(key === "z" ? 1 : -1, event.shiftKey);
    } else if (Object.hasOwn(directions, key)) {
      const [dx, dy] = directions[key];
      const step = event.shiftKey ? 1 : 10;
      pan(crop(), rect, dx * step, dy * step, false);
    } else if (event.shiftKey) {
      return false;
    } else if (key === "l") {
      if (!event.repeat) change(rotateCrop(image, crop(), -1), "rotate");
    } else if (Object.hasOwn(shortcuts, key)) {
      if (!event.repeat) {
        button(shortcuts[key]).click();
        if (key === "k" && !ratios.inert) ratios.querySelector("button").focus();
      }
    } else return false;
    return true;
  }

  function wheel(event) {
    if (!image || !(frame.contains(event.target) || editor.contains(event.target))) return false;
    event.preventDefault();
    if (drag || !event.deltaY) return true;
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1);
    const x = actions.contains(event.target) ? 0 : (event.clientX - rect.left) / rect.width - 0.5;
    const y = actions.contains(event.target) ? 0 : (event.clientY - rect.top) / rect.height - 0.5;
    change(zoomCrop(image, crop(), Math.exp(-delta * 0.0015), x, y), "zoom", true);
    return true;
  }

  function startPinch(initial) {
    if (!drag) return;
    cancelDrag();
    const start = crop(), selected = image;
    const x = (initial.clientX - rect.left) / rect.width - 0.5;
    const y = (initial.clientY - rect.top) / rect.height - 0.5;
    return point => {
      if (image !== selected) return;
      const dx = (point.clientX - initial.clientX) / rect.width;
      const dy = (point.clientY - initial.clientY) / rect.height;
      change(zoomCrop(image, start, point.distance / initial.distance, x, y, dx, dy), "zoom", true);
    };
  }

  workspace.addEventListener("pointerdown", event => {
    if (!image || event.button !== 0 || state.pinch || actions.contains(event.target)) return;
    setMenu(false);
    const handle = event.target.closest(".crop-handle");
    if (!handle && !frame.contains(event.target)) return clear();
    clearCenterGuides();
    event.preventDefault();
    event.stopPropagation();
    const target = handle ?? frame;
    target.setPointerCapture(event.pointerId);
    drag = {
      pointerId: event.pointerId, target, edge: Number(handle?.dataset.edge) || 0,
      x: event.clientX, y: event.clientY, dx: 0, dy: 0, start: crop(), rect, snapshot: captureState(),
    };
    if (event.shiftKey && !handle) pan(drag.start, rect, 0, 0, true);
  }, true);

  function pan(start, box, dx, dy, snap) {
    const sx = start.width / box.width, sy = start.height / box.height;
    const distance = snap ? DRAG_SNAP_DISTANCE * Math.min(sx, sy) : 0;
    change(moveCrop(image, start, -dx * sx, -dy * sy, distance, setSnaps), "pan", true);
  }

  function updateModifier(event) {
    if (!drag || drag.edge || event.key !== "Shift" || event.repeat) return;
    pan(drag.start, drag.rect, drag.dx, drag.dy, event.shiftKey);
  }
  listen(window, "keydown", updateModifier);
  listen(window, "keyup", updateModifier);

  function resizeBy(distance, scrolling = false) {
    if (!drag?.edge || !distance) return false;
    const { start, edge } = drag;
    const horizontal = state.orientation === "horizontal";
    const axis = horizontal ? "width" : "height";
    const cross = horizontal ? "height" : "width";
    const scale = start[cross] / (state.layout[cross] * state.zoom);
    const minimum = Math.min(start[axis], 24 * scale);
    const length = crop()[axis];
    const next = resizeCrop(image, start, horizontal, Math.max(minimum, length + distance * scale), edge);
    if (Math.abs(next[axis] - length) < 1e-8) return false;
    // Keep the original anchor across clamps. During edge scrolling, pin the grabbed side instead.
    const end = scrolling ? edge > 0 : edge < 0;
    if (drag.anchor?.end !== end) {
      const origin = horizontal ? state.translateX : state.translateY;
      drag.anchor = { end, position: origin + (end ? state.layout[axis] * state.zoom : 0) };
    }
    change(next, "resize", true, drag.anchor);
    return true;
  }

  workspace.addEventListener("pointermove", event => {
    if (drag?.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    const distance = drag.edge * (state.orientation === "horizontal" ? dx - drag.dx : dy - drag.dy);
    drag.dx = dx;
    drag.dy = dy;
    if (!drag.edge) return pan(drag.start, drag.rect, dx, dy, event.shiftKey);
    if (!distance) return;
    const edge = drag.edge;
    if (resizeBy(getResizeDistance(distance)) && drag && distance > 0) {
      updateAutoScroll("resize", event.clientX, event.clientY, edge);
    } else {
      stopAutoScroll("resize");
    }
  });

  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    workspace.addEventListener(type, event => {
      if (drag?.pointerId === event.pointerId) cancelDrag();
    });
  }
  listen(window, "blur", cancelDrag);
  listen(window, "resize", () => {
    cancelDrag();
    toolbar = null;
  });

  return {
    select, clear, position, wheel, cancelDrag, startPinch, shortcut,
    extendResize: distance => resizeBy(distance, true),
    get selected() { return image; },
    get dragSnapshot() { return drag?.snapshot; },
    escape() {
      if (!image) return false;
      if (!ratios.inert) {
        setMenu(false);
        cropButton.focus({ preventScroll: true });
      } else clear();
      return true;
    },
  };
}
