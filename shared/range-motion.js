import { listen, onLeave } from "./lifecycle.js";

// Gooey Move on one axis. Only the painted bar follows the spring.
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

export function advanceSpring(spring, elapsed, stiffness = 380, damping = 18) {
  while (elapsed > 0) {
    const dt = Math.min(elapsed, 1 / 120);
    spring.velocity += ((spring.target - spring.position) * stiffness - spring.velocity * damping) * dt;
    spring.position += spring.velocity * dt;
    elapsed -= dt;
  }
}

export function setupRangeMotion(fill) {
  const spring = { velocity: 0 };
  let width, halfHeight, lastTime, frame = 0;

  function rest() {
    cancelAnimationFrame(frame);
    frame = 0;
    spring.position = spring.target;
    spring.velocity = 0;
    fill.style.removeProperty("--move-offset");
    fill.style.removeProperty("--move-scale-y");
  }

  function paint(now) {
    advanceSpring(spring, Math.min((now - lastTime) / 1000, .064));
    lastTime = now;
    const speed = Math.abs(spring.velocity) * width;
    const lag = (spring.position - spring.target) * width;
    if (Math.abs(lag) < .05 && speed < 1) {
      rest();
      return;
    }

    const stretch = Math.min(.3, speed * .0006);
    const offset = halfHeight * (Math.tanh(lag / halfHeight) + stretch);
    fill.style.setProperty("--move-offset", `${offset}px`);
    fill.style.setProperty("--move-scale-y", String(1 / (1 + .65 * stretch)));
    frame = requestAnimationFrame(paint);
  }

  onLeave(rest);
  listen(reducedMotion, "change", rest);
  return value => {
    if (spring.target === value) return;
    spring.target = value;
    if (spring.position === undefined || reducedMotion.matches) {
      rest();
      return;
    }
    if (frame) return;
    width = fill.parentElement.clientWidth;
    halfHeight = fill.parentElement.clientHeight / 2;
    if (!width || !halfHeight) {
      rest();
      return;
    }
    lastTime = performance.now();
    paint(lastTime);
  };
}
