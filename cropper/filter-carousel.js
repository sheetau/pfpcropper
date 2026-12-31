import { listen, onLeave, watch } from "../shared/lifecycle.js";

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const PULL_LIMIT = 1.5; // In thumbnail pitches along the ring.

function canScroll(target) {
  const page = document.scrollingElement;
  if (page.scrollHeight > page.clientHeight || page.scrollWidth > page.clientWidth) return true;
  for (let node = target; node && node !== page; node = node.parentElement) {
    const vertical = node.scrollHeight > node.clientHeight;
    const horizontal = node.scrollWidth > node.clientWidth;
    if (!vertical && !horizontal) continue;
    const { overflowX, overflowY } = getComputedStyle(node);
    if (vertical && /auto|scroll/.test(overflowY)) return true;
    if (horizontal && /auto|scroll/.test(overflowX)) return true;
  }
  return false;
}

export function setupFilterCarousel(gallery, tiles, { select, paintTile, syncPreviews }) {
  const wheelTarget = gallery.closest(".image-editor #filter-panel") ?? window;
  const last = tiles.length - 1;
  const clamp = value => Math.max(0, Math.min(last, value));
  let position = 0, target = 0, frame = 0, lastTime;
  let width, side, pitch, half, step, gesture, dragged = false;

  // Project both edges onto the front half of a cylinder. Clamping the
  // angles clips tiles at the silhouette without ever scaling their height.
  function project(angle) {
    return width / 2 * Math.sin(Math.max(-Math.PI / 2, Math.min(Math.PI / 2, angle)));
  }

  function layout() {
    if (!width || !side) return;
    tiles.forEach((tile, i) => {
      const angle = (i - position) * step;
      const hidden = Math.abs(angle) >= Math.PI / 2 + half;
      if (tile.hidden !== hidden) {
        tile.hidden = hidden;
        if (!hidden) paintTile(tile, i);
      }
      if (hidden) return;
      // The front canvas already sits at the center. Avoid subpixel resampling.
      if (i === position) {
        tile.style.transform = "";
        return;
      }
      const left = project(angle - half);
      const right = project(angle + half);
      tile.style.transform = `translateX(${(left + right) / 2}px) scaleX(${(right - left) / side})`;
    });
  }

  watch(new ResizeObserver(([entry]) => {
    ({ width, height: side } = entry.contentRect);
    if (!width || !side) {
      wheelTarget.removeEventListener("wheel", onWheel);
      return;
    }
    listen(wheelTarget, "wheel", onWheel, { passive: false });
    pitch = Math.min(width, side + parseFloat(getComputedStyle(gallery).columnGap));
    half = Math.asin(Math.min(1, side / width));
    step = 2 * Math.asin(pitch / width);
    layout();
    syncPreviews();
  })).observe(gallery);

  onLeave(stop);
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function animate(now) {
    const dt = Math.max(0, now - lastTime) / 1000;
    lastTime = now;
    position += (target - position) * (1 - Math.exp(-22 * dt));
    if (Math.abs(target - position) < .002 || reducedMotion.matches) {
      position = target;
      frame = 0;
    } else {
      frame = requestAnimationFrame(animate);
    }
    layout();
  }

  function align(index, immediate = false) {
    stop();
    gesture = null;
    target = clamp(index);
    if (immediate || !width || reducedMotion.matches) {
      position = target;
      layout();
    } else if (position !== target) {
      lastTime = performance.now();
      frame = requestAnimationFrame(animate);
    }
  }

  function choose(index, edit = "cycle-filter") {
    align(index);
    select(target, edit);
  }

  gallery.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || !pitch) return;
    stop();
    dragged = false;
    // Invert the resistance when grabbing the strip during its return.
    const edge = clamp(position);
    const pull = position - edge;
    const start = edge + pull / (1 - Math.abs(pull) / PULL_LIMIT);
    gesture = { id: event.pointerId, x: event.clientX, start, original: target };
    event.target.setPointerCapture(event.pointerId);
  });
  gallery.addEventListener("pointermove", event => {
    if (event.pointerId !== gesture?.id) return;
    const dx = event.clientX - gesture.x;
    if (!dragged && Math.abs(dx) < 4) return;
    dragged = true;
    const raw = gesture.start - dx / pitch;
    const edge = clamp(raw);
    const pull = raw - edge;
    // Follow the pointer one-to-one at the boundary, then gradually resist.
    position = edge + pull / (1 + Math.abs(pull) / PULL_LIMIT);
    target = Math.round(edge);
    layout();
    select(target, "cycle-filter");
  });
  function release(event) {
    if (event.pointerId !== gesture?.id) return;
    align(target);
  }
  gallery.addEventListener("pointerup", release);
  gallery.addEventListener("pointercancel", release);
  gallery.addEventListener("lostpointercapture", release);
  gallery.addEventListener("dragcancel", event => {
    if (event.pointerId !== gesture?.id) return;
    event.preventDefault();
    dragged = true;
    choose(gesture.original);
  });
  gallery.addEventListener("click", event => {
    if (dragged && event.detail) return;
    const index = tiles.indexOf(event.target);
    if (index >= 0) choose(index, "select");
  });

  function onWheel(event) {
    if (gesture || event.defaultPrevented || event.ctrlKey || event.metaKey) return;
    if (!(event.target instanceof Element) || !gallery.clientHeight || gallery.inert) return;
    if (event.target.closest(".range-control, .cropper-area")) return;
    if (!gallery.contains(event.target) && canScroll(event.target)) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!delta || (delta < 0 ? target === 0 : target === last)) return;
    event.preventDefault();
    choose(target + Math.sign(delta));
  }

  gallery.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const keys = { ArrowLeft: target - 1, ArrowRight: target + 1, Home: 0, End: last };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    choose(keys[event.key]);
  });
  return align;
}
