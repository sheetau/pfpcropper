import { glassScene } from "../shared/tool-title.js";
import { pageSignal, watch } from "../shared/lifecycle.js";

function lightweightThumb(thumb, size, advance, thumbLensRect) {
  let last, pending = false;
  function tick(now) {
    const frame = advance(now, Math.max(0, Math.min((now - last) / 1000, 0.05)));
    last = now;
    const rect = thumbLensRect(size, frame, false, "slider");
    thumb.style.opacity = frame.progress;
    thumb.style.transform = `translateX(${frame.lensOffset}px) scale(${rect.width / size.width}, ${rect.height / size.height})`;
    pending = frame.moving;
    if (pending) requestAnimationFrame(tick);
  }
  return {
    wake() {
      if (pending) return;
      pending = true;
      last = performance.now();
      requestAnimationFrame(tick);
    },
  };
}

function slider(bar, change, engine, animateThumb) {
  const track = bar.querySelector("[data-lg-slider]");
  const rail = bar.querySelector("[data-lg-slider-rail]");
  const thumb = bar.querySelector("#navigator-thumb");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const machine = engine.createSliderMachine({ reducedMotion: () => reduced.matches });
  const size = {};
  const fraction = () => Number(track.style.getPropertyValue("--lg-slider-fraction"));
  let grab, excess = 0, width = 0;
  watch(new ResizeObserver(([entry]) => { width = entry.contentRect.width; })).observe(rail);

  // The value can snap to a page. Keep the moving fill and lens on the same
  // spring, separately from that target and from keyboard navigation.
  function advance(now, dt) {
    const frame = machine.advance(dt, now, fraction() * width, excess, size, width);
    const moving = machine.pressed || frame.moving;
    track.toggleAttribute("data-dragging", moving);
    if (moving && width > 0) {
      track.style.setProperty("--_lg-position", String(frame.position / width));
    } else {
      track.style.removeProperty("--_lg-position");
    }
    const strain = Math.abs(frame.pull) / engine.slider.pullLimit;
    track.style.setProperty("--_lg-pull", `${frame.pull}px`);
    track.style.setProperty("--_lg-thickness", String(1 - strain * engine.slider.trackSqueeze));
    return frame;
  }
  const animation = animateThumb
    ? animateThumb(thumb, advance)
    : lightweightThumb(thumb, size, advance, engine.thumbLensRect);

  function press(x) {
    const bounds = track.getBoundingClientRect();
    const handle = thumb.getBoundingClientRect();
    width = rail.getBoundingClientRect().width;
    if (!width) return;
    size.width = thumb.offsetWidth;
    size.height = thumb.offsetHeight;
    const now = performance.now();
    const onThumb = Math.abs(x - handle.left - handle.width / 2) <= Math.max(24, handle.width / 2);
    const seek = Math.max(0, Math.min(1, (x - bounds.left) / bounds.width));
    const start = machine.advance(0, now, fraction() * width, 0, size, width);
    grab = {
      x, width: bounds.width, fraction: onThumb ? start.position / width : seek,
      time: now, lastX: x, speed: null, velocity: 0,
    };
    machine.press(now, false, false, undefined, !onThumb);
    if (!onThumb) change(seek);
    animation.wake();
  }
  function drag(x) {
    if (!grab) return;
    const now = performance.now();
    const ms = now - grab.time;
    if (ms > 0) {
      const speed = ms < 1 ? 0 : (x - grab.lastX) * 1000 / ms;
      grab.velocity = grab.speed === null ? speed : 0.2 * speed + 0.8 * grab.speed;
      grab.speed = speed;
      grab.time = now;
      grab.lastX = x;
    }
    const next = grab.fraction + (x - grab.x) / grab.width;
    excess = (next - Math.max(0, Math.min(1, next))) * grab.width;
    change(next);
    animation.wake();
  }
  function release(commit) {
    if (!grab) return;
    const now = performance.now();
    if (commit && grab.speed !== null && now - grab.time < 50) {
      const projected = machine.project(grab.velocity, width, grab.width);
      if (projected !== null) change(projected);
    }
    grab = null;
    excess = 0;
    machine.release(now);
    animation.wake();
  }
  return { press, drag, release };
}

export async function setupGlass(setNavigatorProgress) {
  const signal = pageSignal();
  for (const control of document.querySelectorAll(".add-btn")) {
    const lens = document.createElement("span");
    lens.className = "add-lens";
    lens.dataset.tooltipAnchor = "";
    lens.append(control.querySelector(".add-icon"));
    control.append(lens);
  }
  const bar = document.getElementById("navigator");
  // Keep the controls usable while the desktop renderer loads. Touch devices
  // stay on this CSS treatment and only load the slider physics.
  document.body.classList.add("is-lightweight");
  if (!glassScene) {
    const engine = await import("./slider-motion.min.js");
    if (!signal.aborted) return { slider: slider(bar, setNavigatorProgress, engine) };
    return;
  }

  const [scene, { engine, setupScene }] = await Promise.all([glassScene, import("./glass-scene.js")]);
  if (signal.aborted) return;
  document.body.classList.remove("is-lightweight");
  const animateThumb = setupScene(scene, bar);
  return { slider: slider(bar, setNavigatorProgress, engine, animateThumb) };
}
