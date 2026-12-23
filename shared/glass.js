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

// Static icons share the label texture. Leave live SVG animation to the
// browser at rest, since serializing it would restart the Merger SMIL loop.
function lensLogo(scene, link, muted) {
  const logo = link.firstElementChild;
  const canvas = document.createElement("canvas");
  canvas.className = "lens-logo";
  canvas.width = canvas.height = 64;
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  logo.dataset.lgIgnore = "";
  link.append(canvas);
  let face;
  function paint() {
    const image = logo.matches("img") ? logo : logo.querySelector("img, image, canvas");
    if (image instanceof HTMLImageElement && !image.naturalWidth) return;
    ctx.clearRect(0, 0, 64, 64);
    if (!image) {
      const svg = logo.querySelector(".eye-tracker");
      if (!svg) return;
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
    ctx.fillStyle = muted;
    ctx.fillRect(0, 0, 64, 64);
    ctx.globalCompositeOperation = "source-over";
    scene.invalidate(canvas);
  }
  if (!link.hasAttribute("aria-current") || logo.matches(".ico-avatar")) {
    const image = logo.matches("img") ? logo : logo.querySelector("img");
    if (image.complete) paint();
    else image.addEventListener("load", paint, { once: true });
    return null;
  }
  logo.dataset.liveLogo = "";
  return {
    paint,
    clear() {
      ctx.clearRect(0, 0, 64, 64);
      scene.invalidate(canvas);
    },
    inGlass(active) { logo.toggleAttribute("data-in-glass", active); },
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

// Switch once the lens is down over its destination. The springs keep
// settling by fractions of a pixel for several more tenths of a second.
function landed(frame, target) {
  const lens = frame.lens;
  const offset = lens.x - target.x + (lens.width - target.width) / 2;
  return frame.lift <= 0.18 && frame.expansion <= 0.06 &&
    Math.abs(offset) <= 5 && Math.abs(lens.width - target.width) <= 8 &&
    Math.abs(lens.height - target.height) <= 4;
}

export function setupTitle(scene, bar) {
  const links = [...bar.querySelectorAll("a")];
  const muted = getComputedStyle(bar).getPropertyValue("--color-secondary");
  const current = bar.querySelector("[aria-current]");
  const live = links.map(link => lensLogo(scene, link, muted)).find(Boolean);
  const selectionColor = [1, 1, 1, 1];
  const pillTint = [1, 1, 1, 0.12];
  let finish;
  const measure = () => {
    const rect = bar.getBoundingClientRect();
    return {
      bar: box(bar, rect), segments: links.map(link => box(link, rect)), dpr: devicePixelRatio,
    };
  };
  let layout = measure();
  const lens = engine.createLensMachine(layout, links.indexOf(current), {
    profile: "segmented", reducedMotion: () => scene.reducedMotion,
  });
  const surface = scene.addSurface(bar, { ...capsule, steady: true, ...engine.lensRoom(layout, "segmented") });
  // Keep the same rasterized glyphs and icons before, during and after a drag.
  surface.update({ labelsInGlass: true });
  let lifted = false, lastPaint = 0;
  const animation = motion(scene, surface, (now, dt) => {
    const frame = lens.advance(dt, now);
    if (live) {
      const refracting = !scene.reducedMotion && (bar.dataset.tracking === "slide" || frame.lensAlpha > .001);
      if (refracting && (!lifted || now - lastPaint >= 1000 / 30)) {
        live.paint();
        lastPaint = now;
      }
      if (lifted !== refracting) {
        lifted = refracting;
        if (!lifted) live.clear();
        afterPresent(scene, bar, () => live.inGlass(refracting));
      }
    }
    const shapes = engine.lensShapes(frame, {
      bar: "capsule", segment: null, restBar: layout.bar, selectionColor,
    });
    // Preserve the light pill on our dark backdrop when selection ink is enabled.
    for (const shape of shapes) if (shape.role === "pill") shape.tint = pillTint;
    if (finish && (!frame.moving || landed(frame, layout.segments[frame.selected]))) {
      const done = finish;
      finish = null;
      afterPresent(scene, bar, done);
    }
    return { moving: frame.moving || lifted, shapes };
  });
  const observer = new ResizeObserver(() => {
    layout = measure();
    lens.layout(layout);
    surface.update(engine.lensRoom(layout, "segmented"));
    animation.wake();
  });
  observer.observe(bar);
  for (const link of links) observer.observe(link);
  return setupTitleInput(bar, lens, animation.wake, () => {
    if (scene.error || scene.reducedMotion || !bar.hasAttribute("data-lg-entered")) return;
    return new Promise(resolve => { finish = resolve; });
  });
}
