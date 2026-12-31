import { setupTitleInput } from "./title-input.js";
import * as engine from "./liquid-glass.min.js";

export { engine };

const capsule = { radius: "capsule" };

export function createScene(root) {
  return engine.createGlassScene({
    root, material: "clear", appearance: "dark", adaptive: false, backdrop: "#000",
  });
}

// Use the package's motion machines on the existing native buttons and links.
// An idle control does no layout work and posts no shapes to the worker.
export function motion(scene, surface, advance, movesLayout = false) {
  let active = false, previous = [];
  const stop = scene.animate((now, dt) => {
    if (!active) return false;
    const { shapes, moving } = advance(now, dt);
    if (!engine.sameShapes(previous, shapes)) {
      surface.setShapes(shapes);
      previous = shapes;
    }
    active = moving;
    return moving;
  }, { movesLayout });
  return {
    wake() { active = true; scene.requestFrame(); },
    remove() { stop(); surface.remove(); },
  };
}

export function box(element, parent) {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left - parent.left, y: top - parent.top, width, height };
}

// Reuse the face outline and the eye tracker's current transforms. Re-encoding
// and decoding the whole SVG on every eye movement delays the lens handoff.
function facePainter(svg) {
  const outline = new Path2D(svg.querySelector("path").getAttribute("d"));
  const eyes = svg.querySelectorAll("mask g rect");
  const scale = 64 / svg.viewBox.baseVal.width;
  return ctx => {
    ctx.scale(scale, scale);
    ctx.fillStyle = "white";
    ctx.fill(outline);
    ctx.globalCompositeOperation = "destination-out";
    for (const eye of eyes) {
      ctx.save();
      const m = eye.transform.baseVal[0]?.matrix;
      if (m) ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
      ctx.beginPath();
      ctx.roundRect(eye.x.baseVal.value, eye.y.baseVal.value, eye.width.baseVal.value,
        eye.height.baseVal.value, eye.rx.baseVal.value);
      ctx.fill();
      ctx.restore();
    }
  };
}

const logoFadeMs = 200;

function logoProgress(now, start) {
  const t = Math.min(1, Math.max(0, (now - start) / logoFadeMs));
  return t * t * (3 - 2 * t);
}

// Static icons share the label texture. Leave live SVG animation to the
// browser at rest, since serializing it would restart the Merger SMIL loop.
function lensLogo(scene, link, muted, fade = false) {
  const logo = link.firstElementChild;
  logo.dataset.lgIgnore = "";
  let canvas = link.querySelector(".lens-logo");
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.className = "lens-logo";
    canvas.width = canvas.height = 64;
    canvas.setAttribute("aria-hidden", "true");
    if (typeof OffscreenCanvas !== "undefined" && OffscreenCanvas.prototype.transferToImageBitmap) {
      let buffer;
      canvas.glassSnapshot = (width, height) => {
        if (buffer?.width !== width || buffer.height !== height) buffer = new OffscreenCanvas(width, height);
        const context = buffer.getContext("2d");
        if (!context) return;
        context.drawImage(canvas, 0, 0, width, height);
        return buffer.transferToImageBitmap();
      };
    }
    link.append(canvas);
  }
  const ctx = canvas.getContext("2d");
  const live = link.hasAttribute("aria-current") && !logo.matches(".ico-avatar, .editor-avatar");
  let face, previous, start;
  const created = performance.now();
  if (fade) {
    previous = document.createElement("canvas");
    previous.width = previous.height = canvas.width;
    previous.getContext("2d").drawImage(canvas, 0, 0);
  }
  function paint(now, opacity = 1) {
    if (logo !== link.firstElementChild) return;
    const image = logo.matches("img") ? logo : logo.querySelector("img, image, canvas");
    if (image instanceof HTMLImageElement && !image.naturalWidth) {
      if (image.complete) previous = null;
      return;
    }
    // Merger inserts its animated path on the first visible frame. The SVG
    // poster can still be decoding then, so keep the existing texture.
    const svg = !image && logo.querySelector(".eye-tracker");
    if ((!image && !svg) || (image instanceof SVGImageElement && image.style.display !== "none" && previous)) {
      // Fall back to the native poster if motion is disabled or unavailable.
      if (scene.reducedMotion || now - created >= logoFadeMs) previous = null;
      return;
    }
    ctx.clearRect(0, 0, 64, 64);
    if (svg) {
      face ??= facePainter(svg);
      ctx.save();
      face(ctx);
      ctx.restore();
    } else if (image.style.display === "none") {
      ctx.save();
      ctx.translate(32, 32);
      for (const path of logo.querySelectorAll("path")) {
        const d = getComputedStyle(path).d;
        const outline = d?.startsWith('path("') ? d.slice(6, -2) : path.getAttribute("d");
        if (!outline) continue;
        ctx.fillStyle = path.getAttribute("fill");
        ctx.fill(new Path2D(outline), "evenodd");
      }
      ctx.restore();
    } else {
      ctx.drawImage(image, 0, 0, 64, 64);
    }
    // Keep the original alpha so the shader can light just the refracted pixels.
    ctx.globalCompositeOperation = "source-in";
    ctx.globalAlpha = opacity;
    ctx.fillStyle = muted;
    ctx.fillRect(0, 0, 64, 64);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    if (previous) {
      start ??= now;
      const alpha = logoProgress(now, start);
      if (alpha === 1 || scene.reducedMotion) previous = null;
      else {
        // Sum premultiplied pixels so overlapping strokes keep their opacity.
        ctx.save();
        ctx.globalCompositeOperation = "destination-in";
        ctx.globalAlpha = alpha;
        ctx.fillRect(0, 0, 64, 64);
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 1 - alpha;
        ctx.drawImage(previous, 0, 0);
        ctx.restore();
      }
    }
    scene.invalidate(canvas);
  }
  if (live) logo.dataset.liveLogo = "";
  else if (!fade) {
    const image = logo.matches("img") ? logo : logo.querySelector("img");
    if (image.complete) paint();
    else image.addEventListener("load", paint, { once: true });
  }
  return {
    element: logo, live, paint,
    get fading() { return Boolean(previous); },
    clear() {
      ctx.clearRect(0, 0, 64, 64);
      scene.invalidate(canvas);
    },
    showNative(amount) {
      logo.toggleAttribute("data-in-glass", amount === 0);
      const blending = amount > 0 && amount < 1;
      const state = blending ? "blending" : "";
      if (logo.dataset.liveLogo !== state) logo.dataset.liveLogo = state;
      if (blending) logo.style.setProperty("--logo-blend", amount);
      else logo.style.removeProperty("--logo-blend");
    },
  };
}

// Align DOM changes with the actual worker frame, including on slower GPUs.
function afterPresent(scene, bar, callback) {
  const frame = scene.frameOf(bar).next;
  requestAnimationFrame(function presented() {
    if (scene.error || scene.frameOf(bar).shown >= frame) callback();
    else requestAnimationFrame(presented);
  });
}

function measureTitle(bar, links) {
  const rect = bar.getBoundingClientRect();
  return { bar: box(bar, rect), segments: links.map(link => box(link, rect)), dpr: devicePixelRatio };
}

export function setupTitle(scene, bar) {
  const links = [...bar.querySelectorAll("a")];
  const muted = getComputedStyle(bar).getPropertyValue("--color-secondary");
  const current = () => links.findIndex(link => link.hasAttribute("aria-current"));
  const logos = links.map(link => lensLogo(scene, link, muted));
  let live = logos.find(logo => logo.live);
  const selectionColor = [1, 1, 1, 1];
  const pillTint = [1, 1, 1, 0.12];
  let layout = measureTitle(bar, links);
  const lens = engine.createLensMachine(layout, current(), {
    profile: "segmented", reducedMotion: () => scene.reducedMotion,
  });
  const surface = scene.addSurface(bar, { ...capsule, steady: true, ...engine.lensRoom(layout, "segmented") });
  // Keep the same rasterized glyphs and icons before, during and after a drag.
  surface.update({ labelsInGlass: true });
  // Label capture temporarily removes data-lg-labels, even on later frames.
  // Latch the first presentation so those captures cannot restart the fade.
  const labelObserver = new MutationObserver(() => {
    if (!bar.hasAttribute("data-lg-labels")) return;
    labelObserver.disconnect();
    bar.dataset.titleReady = "";
  });
  labelObserver.observe(bar, { attributeFilter: ["data-lg-labels"] });
  let lifted = false, lastPaint = 0, switching = false, handoffStart;
  const animation = motion(scene, surface, (now, dt) => {
    const frame = lens.advance(dt, now);
    const paint = now - lastPaint >= 1000 / 30;
    const fading = logos.some(logo => logo.fading);
    if (paint && fading) {
      for (const logo of logos) if (logo.fading && !logo.live) logo.paint(now);
      lastPaint = now;
    }
    if (live) {
      // After a held drag the lens can settle before the view transition.
      // Keep the same rendering layer through the final composited frame.
      const refracting = switching || live.fading || (!scene.reducedMotion &&
        (document.activeViewTransition || bar.dataset.tracking === "slide" || frame.lensAlpha > .001));
      const logo = live;
      if (refracting) {
        const entering = !lifted || handoffStart != null;
        if (paint || entering) {
          logo.paint(now);
          lastPaint = now;
        }
        if (entering) {
          handoffStart = null;
          lifted = true;
          afterPresent(scene, bar, () => {
            if (live === logo && lifted && handoffStart == null) logo.showNative(0);
          });
        }
      } else if (lifted) {
        // Sample both layers on one clock. Waiting for the worker before
        // updating the SVG would leave a gap on every frame of this fade.
        handoffStart ??= now;
        const alpha = scene.reducedMotion ? 1 : logoProgress(now, handoffStart);
        if (alpha < 1) {
          // The pill already contributes white to the additive blend. Keep a
          // small overlap in the middle to absorb a frame of worker latency.
          logo.showNative(alpha * (1 - pillTint[3]));
          logo.paint(now, (1 - alpha) * (1 + .5 * alpha));
        } else {
          logo.showNative(1);
          logo.clear();
          lifted = false;
          handoffStart = null;
        }
      }
    }
    const shapes = engine.lensShapes(frame, {
      bar: "capsule", segment: null, restBar: layout.bar, selectionColor,
    });
    // Preserve the light pill on our dark backdrop when selection ink is enabled.
    for (const shape of shapes) if (shape.role === "pill") shape.tint = pillTint;
    return { moving: frame.moving || fading || (lifted && !switching), shapes };
  });
  const observer = new ResizeObserver(() => {
    layout = measureTitle(bar, links);
    lens.layout(layout);
    surface.update(engine.lensRoom(layout, "segmented"));
    animation.wake();
  });
  observer.observe(bar);
  for (const link of links) observer.observe(link);
  const input = setupTitleInput(bar, lens, animation.wake);
  return {
    cancel: input.cancel,
    prepare() {
      // Put the outgoing animated logo in the existing label texture before
      // replacing its SVG. This runs in parallel with the page fetch.
      if (!live || scene.error || !bar.hasAttribute("data-title-ready")) return;
      switching = true;
      lastPaint = performance.now();
      live.paint(lastPaint);
      animation.wake();
    },
    update() {
      switching = false;
      const ready = bar.hasAttribute("data-title-ready");
      for (const [i, logo] of logos.entries()) {
        if (logo.element !== links[i].firstElementChild) {
          logos[i] = lensLogo(scene, links[i], muted, ready && !scene.reducedMotion);
        }
      }
      live = logos.find(logo => logo.live);
      lifted = Boolean(live && ready);
      handoffStart = null;
      if (lifted) live.showNative(0);
      layout = measureTitle(bar, links);
      lens.layout(layout);
      input.select(current());
      animation.wake();
    },
  };
}
