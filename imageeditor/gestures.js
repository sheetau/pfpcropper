import { listen, watch } from "../shared/lifecycle.js";
import { DRAG_SNAP_DISTANCE } from "../shared/snap-guides.js";
import { ZOOM_STEP } from "../shared/range-steps.js";
import { cornerTouchesImage, screenVectorToLocal, snapRotationForSlider } from "../cropper/geometry.js";
import { clampPosition, resize, selectCrop, showsWholeImage, wrap } from "./geometry.js";
import { hitTest, rotationCursor } from "./crop-cursor.js";

export function setupGestures({
  stage, area, frame, backdrop, view, scale, commit, rotate, finishMotion, settleFrame,
  zoomPercent, zoomPreview, zoomSource,
}) {
  const points = new Map();
  const corners = [...frame.querySelectorAll(".crop-corner")].map(element => ({
    element,
    x: element.classList.contains("left") ? -0.5 : 0.5,
    y: element.classList.contains("top") ? -0.5 : 0.5,
  }));
  let drag, pinch, hover, pinned = false;

  function showContacts(state) {
    for (const { element, x, y } of corners) {
      const touching = cornerTouchesImage(state, x * state.crop.width, y * state.crop.height);
      element.classList.toggle("is-touching", touching);
    }
  }

  function pin(value) {
    pinned = value;
    backdrop.pin(value);
    stage.style.cursor = "";
  }

  function hit(e) {
    const visible = frame.classList.contains("is-visible");
    const handle = hitTest((visible ? frame : area).getBoundingClientRect(),
      e.clientX, e.clientY, visible, e.pointerType === "touch");
    if (handle?.mode === "move" && showsWholeImage(view())) {
      return { mode: "select", cursor: "crosshair" };
    }
    return handle;
  }

  // Shortcuts and temporary guides can change the hit area under a still mouse.
  function refreshCursor() {
    if (!points.size) stage.style.cursor = hover && view() ? hit(hover)?.cursor ?? "" : "";
  }
  watch(new MutationObserver(refreshCursor)).observe(frame, { attributeFilter: ["class"] });
  stage.addEventListener("pointerleave", () => { hover = null; });

  function start(e, handle, wasPinned) {
    const rect = area.getBoundingClientRect();
    const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    drag = { handle, wasPinned, start: view(), x: e.clientX, y: e.clientY, scale: scale(), cx, cy, rect,
      left: area.parentElement.offsetLeft, top: area.parentElement.offsetTop,
      angle: Math.atan2(e.clientY - cy, e.clientX - cx), pointer: e };
    stage.style.cursor = handle.mode === "rotate" ? rotationCursor(drag.angle) : handle.cursor;
  }

  function moveBy(start, dx, dy, distance) {
    const delta = screenVectorToLocal(start, dx, dy);
    const next = { ...start, pivot: null, localOffsetX: start.localOffsetX - delta.x,
      localOffsetY: start.localOffsetY - delta.y };
    const snaps = clampPosition(next, distance);
    if (next.localOffsetX === view().localOffsetX && next.localOffsetY === view().localOffsetY) {
      backdrop.setSnaps(snaps);
    } else commit(next, "move", snaps);
  }

  function drawSelection(e, square) {
    const { start, rect, scale, x, y, left, top } = drag;
    const clamp = (v, max) => Math.max(0, Math.min(max, Math.round(v)));
    const x0 = clamp(x - rect.left, rect.width), y0 = clamp(y - rect.top, rect.height);
    let x1 = clamp(e.clientX - rect.left, rect.width), y1 = clamp(e.clientY - rect.top, rect.height);
    if (square) {
      const sx = e.clientX < x ? -1 : 1, sy = e.clientY < y ? -1 : 1;
      const side = Math.min(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)),
        sx > 0 ? rect.width - x0 : x0, sy > 0 ? rect.height - y0 : y0);
      x1 = x0 + sx * side;
      y1 = y0 + sy * side;
    }
    const box = {
      x: Math.min(x0, x1, rect.width - 1), y: Math.min(y0, y1, rect.height - 1),
      width: Math.max(1, Math.abs(x1 - x0)), height: Math.max(1, Math.abs(y1 - y0)),
    };
    commit(selectCrop(start, rect, box, square), "resize", undefined, {
      dragScale: scale,
      selection: { left: left + box.x, top: top + box.y, width: box.width, height: box.height },
    });
  }

  function update(e, modifiers = e) {
    const { handle, start, x, y, scale, cx, cy, angle } = drag;
    drag.pointer = e;
    const dx = (e.clientX - x) / scale, dy = (e.clientY - y) / scale;
    if (!drag.moved) {
      const distance = Math.hypot(e.clientX - x, e.clientY - y);
      if (handle.mode === "select" && distance < 1) return;
      if (handle.mode === "rotate" && distance < 3) return;
      drag.moved = true;
      frame.classList.add("is-dragging");
    }
    if (handle.mode === "select") {
      drawSelection(e, modifiers.shiftKey);
    } else if (handle.mode === "resize") {
      const next = resize(start, handle, dx, dy, modifiers.shiftKey, modifiers.altKey);
      if (next !== view()) commit(next, "resize", undefined, { dragScale: scale });
    } else if (handle.mode === "rotate") {
      const current = Math.atan2(e.clientY - cy, e.clientX - cx);
      stage.style.cursor = rotationCursor(current);
      const rotation = (current - angle) * 180 / Math.PI;
      const value = wrap(Math.round(start.rotation + rotation * start.flipX * start.flipY));
      const next = modifiers.shiftKey ? snapRotationForSlider(value) : value;
      if (next !== view().rotation) rotate(next, start);
    } else moveBy(start, dx, dy, modifiers.shiftKey ? DRAG_SNAP_DISTANCE / scale : 0);
  }

  function pinchDistance() {
    const [a, b] = points.values();
    return Math.max(1, Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY));
  }

  function endDrag(settle = true) {
    frame.classList.remove("is-dragging");
    if (settle && drag?.moved && (drag.handle.mode === "resize" || drag.handle.mode === "select")) settleFrame();
    drag = null;
  }

  listen(document, "pointerdown", e => {
    if (view() && !points.size && !stage.contains(e.target) && !e.target.closest("#crop-panel")) pin(false);
  }, true);

  stage.addEventListener("pointerdown", e => {
    if (!view() || e.button !== 0 || points.size >= 2) return;
    const handle = hit(e);
    if (!handle && !points.size) return pin(false);
    e.preventDefault();
    finishMotion();
    const wasPinned = pinned;
    pin(true);
    stage.setPointerCapture(e.pointerId);
    points.set(e.pointerId, e);
    if (points.size === 2) {
      // The first finger may have started a selection before the pinch.
      if (drag?.handle.mode === "select" && drag.moved) commit(drag.start, "resize");
      const keepFrame = drag?.wasPinned ?? wasPinned;
      endDrag();
      pin(keepFrame);
      pinch = { distance: pinchDistance(), image: keepFrame,
        percent: keepFrame ? view().coverScale * 100 : zoomPercent(), start: view() };
    } else {
      start(e, handle, wasPinned);
      if (handle.mode === "move" && e.shiftKey) update(e);
    }
  });
  stage.addEventListener("pointermove", e => {
    if (!view()) return;
    hover = e.pointerType === "touch" ? null : e;
    if (!points.has(e.pointerId)) {
      refreshCursor();
      return;
    }
    points.set(e.pointerId, e);
    if (pinch && points.size === 2) {
      const zoom = pinch.image ? zoomSource : zoomPreview;
      zoom(pinch.percent * pinchDistance() / pinch.distance);
    } else if (drag) update(e);
  });
  function release(e) {
    if (!points.delete(e.pointerId)) return;
    const dismiss = e.type === "pointerup" && drag?.handle.mode === "rotate" && !drag.moved;
    endDrag();
    // Lifting one finger after a pinch must not start a pan.
    if (points.size) return;
    pinch = null;
    if (dismiss) pin(false);
    else {
      backdrop.reset();
      refreshCursor();
    }
  }
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) stage.addEventListener(event, release);
  function cancel(settle = true) {
    endDrag(settle);
    points.clear();
    pinch = null;
    stage.style.cursor = "";
    backdrop.reset();
  }
  listen(window, "blur", () => cancel());
  function modifier(e) {
    if (drag && !e.repeat && (e.key === "Shift" || e.key === "Alt")) {
      e.preventDefault();
      update(drag.pointer, e);
    }
  }
  listen(window, "keydown", modifier);
  listen(window, "keyup", modifier);
  stage.addEventListener("dragcancel", event => {
    if (!points.has(event.pointerId)) return;
    event.preventDefault();
    const keepFrame = drag?.wasPinned ?? pinned;
    const original = drag?.start ?? pinch?.start;
    if (pinch && !pinch.image) zoomPreview(pinch.percent);
    cancel(false);
    if (original && view() !== original) commit(original);
    pin(keepFrame);
  });
  listen(window, "keydown", e => {
    if (!e.defaultPrevented && !e.repeat && e.key === "Escape" && view()) pin(false);
  });

  function zoom(step, pointer) {
    if (frame.classList.contains("is-visible")) {
      const rect = area.getBoundingClientRect();
      const dx = pointer ? pointer.clientX - rect.left - rect.width / 2 : 0;
      const dy = pointer ? pointer.clientY - rect.top - rect.height / 2 : 0;
      const inside = Math.abs(dx) <= rect.width / 2 && Math.abs(dy) <= rect.height / 2;
      zoomSource(view().coverScale * 100 + step, inside ? dx / scale() : 0, inside ? dy / scale() : 0);
    } else if (pointer) zoomPreview(zoomPercent() * 1.12 ** Math.sign(step));
    else zoomPreview(zoomPercent() + step);
    refreshCursor();
  }
  stage.addEventListener("wheel", e => {
    if (!view() || e.ctrlKey || e.metaKey) return;
    const delta = e.deltaY || e.deltaX;
    if (!delta) return;
    e.preventDefault();
    if (points.size) return;
    zoom(-Math.sign(delta) * ZOOM_STEP, e);
  }, { passive: false });

  return {
    showContacts, zoom,
    clear(keepFrame = false) {
      cancel();
      if (!keepFrame) pin(false);
    },
    show() { pin(true); },
    toggle() { pin(!pinned); },
    move(dx, dy) { moveBy(view(), dx, dy, 0); },
  };
}
