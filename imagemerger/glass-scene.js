import { listen, onLeave, watch } from "../shared/lifecycle.js";
import { engine, box, motion } from "../shared/glass.js";

export { engine };

const capsule = { radius: "capsule" };
const panel = { radius: 18 };

// The capture engine serializes inline SVG. Standalone SVG cannot load the
// strip's blob URLs, so give the glass a flat view of the loaded frames.
function captureStrip(scene) {
  const canvas = document.createElement("canvas");
  canvas.id = "glass-backdrop";
  canvas.setAttribute("aria-hidden", "true");
  scene.root.prepend(canvas);
  const strip = document.getElementById("media-strip");
  const selection = document.getElementById("image-selection");
  const frameStyle = getComputedStyle(selection, "::after");
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return;
  let pending;

  function paint() {
    pending = false;
    if (scene.error || document.fullscreenElement) return;
    if (!strip.childElementCount) {
      canvas.width = canvas.height = 1;
      scene.invalidate(canvas);
      return;
    }
    const scale = Math.min(devicePixelRatio, 1920 / Math.max(innerWidth, innerHeight));
    const width = Math.round(innerWidth * scale), height = Math.round(innerHeight * scale);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.resetTransform();
    ctx.clearRect(0, 0, width, height);
    const matrix = strip.getCTM();
    if (matrix) {
      // Round shared edges once in the capture's pixel grid. A fractional
      // clip on both neighbours would leave a seam for the lens to magnify.
      const px = x => Math.round((matrix.a * x + matrix.e) * width / innerWidth);
      const py = y => Math.round((matrix.d * y + matrix.f) * height / innerHeight);
      for (const image of strip.querySelectorAll("image[href]:not(.is-placeholder)")) {
        const frame = image.parentElement;
        const x = frame.x.baseVal.value, y = frame.y.baseVal.value;
        const w = frame.width.baseVal.value, h = frame.height.baseVal.value;
        const left = px(x), right = px(x + w), top = py(y), bottom = py(y + h);
        if (right <= 0 || left >= width || bottom <= 0 || top >= height ||
            right <= left || bottom <= top) continue;
        ctx.save();
        ctx.translate(left, top);
        ctx.scale((right - left) / w, (bottom - top) / h);
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();
        try {
          const transforms = image.transform.baseVal;
          if (transforms.length) {
            const m = transforms.getItem(0).matrix;
            ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
          }
          ctx.drawImage(image, 0, 0, image.width.baseVal.value, image.height.baseVal.value);
        } catch (error) {
          // A frame leaving the viewport can lose its image between observer callbacks.
          if (error.name !== "InvalidStateError") throw error;
        } finally {
          ctx.restore();
        }
      }
    }
    // Draw the outer stroke last so adjacent images cannot cover it.
    const [rect] = selection.getClientRects();
    if (rect) {
      const stroke = parseFloat(frameStyle.getPropertyValue("--frame-width"));
      const offset = stroke / 2;
      ctx.scale(width / innerWidth, height / innerHeight);
      ctx.beginPath();
      ctx.roundRect(rect.left - offset, rect.top - offset, rect.width + stroke, rect.height + stroke,
        parseFloat(frameStyle.borderTopLeftRadius) + offset);
      ctx.lineWidth = stroke;
      ctx.strokeStyle = frameStyle.getPropertyValue("--color-white");
      ctx.stroke();
    }
    scene.invalidate(canvas);
  }

  function schedule() {
    if (pending || scene.error) return;
    pending = requestAnimationFrame(paint);
  }
  watch(new MutationObserver(schedule)).observe(strip, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ["href", "class", "transform", "width", "height", "x", "y", "aria-pressed"],
  });
  listen(window, "resize", schedule);
  listen(document, "fullscreenchange", schedule);
  onLeave(() => {
    cancelAnimationFrame(pending);
    canvas.width = canvas.height = 0;
    canvas.remove();
  });
  if (strip.childElementCount) schedule();
}

function toolbar(scene, bar) {
  const menu = bar.classList.contains("popup-menu");
  const surface = scene.addSurface(bar, menu ? panel : capsule);
  const hover = engine.createHighlightMachine({ reducedMotion: () => scene.reducedMotion });
  const animation = motion(scene, surface, (_, dt) => {
    const frame = hover.advance(dt);
    return {
      moving: frame.moving,
      shapes: engine.highlightShapes(frame, menu ? 14 : "capsule", null, surface),
    };
  });
  onLeave(animation.remove);
  function target(button) {
    hover.target(button ? box(button, bar.getBoundingClientRect()) : null, button);
    animation.wake();
  }
  for (const button of bar.querySelectorAll("button")) {
    button.addEventListener("pointerenter", () => target(button.disabled ? null : button));
    button.addEventListener("focus", () => { if (button.matches(":focus-visible")) target(button); });
    button.addEventListener("blur", () => target(null));
  }
  bar.addEventListener("pointerleave", () => target(null));
}

function button(scene, element, control = element) {
  const surface = scene.addSurface(element, { ...capsule, overhang: 14 });
  const highlight = control.matches(".add-btn, #insert-btn, .drop-insert-btn, #new-file-btn");
  const press = engine.createPressMachine({
    reducedMotion: () => scene.reducedMotion,
    scale: control.id === "new-file-btn" ? 1.12 : highlight ? 1.2 : undefined,
  });
  const animation = motion(scene, surface, (_, dt) => {
    const frame = press.advance(dt);
    return { moving: frame.moving, shapes: frame.moving || press.pressed ? engine.pressShapes(frame, surface.radii) : [] };
  });
  function engage() {
    if (press.pressed) return;
    press.size(element.offsetWidth, element.offsetHeight);
    press.press();
    animation.wake();
  }
  function release() {
    if (press.pressed) { press.release(); animation.wake(); }
  }
  if (highlight) {
    let over = false;
    const sync = () => over || control.matches(":focus-visible, .is-drag-target") ? engage() : release();
    control.addEventListener("pointerenter", () => { over = true; sync(); });
    control.addEventListener("pointerleave", () => { over = false; sync(); });
    control.addEventListener("focus", sync);
    control.addEventListener("blur", sync);
    new MutationObserver(sync).observe(control, { attributes: true, attributeFilter: ["class"] });
    sync();
  } else {
    control.addEventListener("pointerdown", event => { if (event.button === 0) engage(); });
    for (const type of ["pointerup", "pointercancel", "pointerleave"]) control.addEventListener(type, release);
  }
  return animation;
}

// Glass surfaces for controls that are inserted and removed after startup.
function observeControls(scene) {
  const selector = ".control-hint, .touch-insert-btn, .drop-insert-btn";
  const surfaces = new Map();
  function attach(element) {
    if (surfaces.has(element)) return;
    const handle = element.matches(".control-hint")
      ? scene.addSurface(element, panel)
      : button(scene, element);
    surfaces.set(element, handle);
  }
  const observer = new MutationObserver(records => {
    for (const { addedNodes, removedNodes } of records) {
      for (const node of removedNodes) {
        if (node.isConnected) continue;
        surfaces.get(node)?.remove();
        surfaces.delete(node);
      }
      for (const node of addedNodes) {
        if (node.isConnected && node.matches?.(selector)) attach(node);
      }
    }
  });
  for (const root of document.querySelectorAll("#glass-root, #touch-insert-controls, #drop-insert-controls")) {
    observer.observe(root, { childList: true });
  }
  document.querySelectorAll(selector).forEach(attach);
  onLeave(() => {
    observer.disconnect();
    for (const handle of surfaces.values()) handle.remove();
  });
}

export function setupScene(scene, bar) {
  captureStrip(scene);
  for (const group of document.querySelectorAll(".icon-group, .export-actions, .popup-menu")) toolbar(scene, group);
  for (const item of document.querySelectorAll("#new-file-btn, #insert-btn")) {
    onLeave(button(scene, item).remove);
  }
  for (const lens of document.querySelectorAll(".add-lens")) onLeave(button(scene, lens, lens.parentElement).remove);
  observeControls(scene);
  onLeave(scene.addSurface(bar, capsule).remove);
  function animateThumb(thumb, advance) {
    const surface = scene.addSurface(thumb, { ...capsule, body: false, lensHeight: 40, overhang: 26 });
    const animation = motion(scene, surface, (now, dt) => {
      const frame = advance(now, dt);
      return { moving: frame.moving, shapes: engine.thumbShapes(surface.size, frame, false, "slider") };
    }, true);
    onLeave(animation.remove);
    return animation;
  }
  return animateThumb;
}
