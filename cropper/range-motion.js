// Gooey Move on one axis. Only the painted bar follows the spring.
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

export function setupRangeMotion(fill) {
  let progress, position, width, halfHeight, lastTime;
  let velocity = 0, frame = 0;

  function rest() {
    cancelAnimationFrame(frame);
    frame = 0;
    position = progress;
    velocity = 0;
    fill.style.removeProperty("--move-offset");
    fill.style.removeProperty("--move-scale-y");
  }

  function paint(now) {
    let elapsed = Math.min((now - lastTime) / 1000, .064);
    lastTime = now;
    while (elapsed > 0) {
      const dt = Math.min(elapsed, 1 / 120);
      velocity += ((progress - position) * 380 - velocity * 18) * dt;
      position += velocity * dt;
      elapsed -= dt;
    }
    const speed = Math.abs(velocity) * width;
    const lag = (position - progress) * width;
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

  reducedMotion.addEventListener("change", rest);
  return value => {
    if (progress === value) return;
    progress = value;
    if (position === undefined || reducedMotion.matches) {
      rest();
      return;
    }
    if (frame) return;
    const bounds = fill.parentElement.getBoundingClientRect();
    width = bounds.width;
    halfHeight = bounds.height / 2;
    if (!width || !halfHeight) {
      rest();
      return;
    }
    lastTime = performance.now();
    paint(lastTime);
  };
}
