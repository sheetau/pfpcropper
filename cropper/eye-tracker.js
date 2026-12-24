import face from "../assets/icons/cropper-mark.svg";

export function setupEyeTracker(avatar) {
  avatar.innerHTML = face;
  const svg = avatar.firstElementChild;
  svg.classList.add("eye-tracker");
  const radius = svg.querySelector("path").getBBox().width / 2;
  const center = svg.viewBox.baseVal.width / 2;
  const eyes = [...svg.querySelectorAll("mask g rect")].map(rect => {
    const { x, y, width, height } = rect.getBBox();
    const offset = (x + width / 2 - center) / radius;
    return { rect, width, height, cx: x + width / 2, cy: y + height / 2, offset, depth: Math.sqrt(1 - offset ** 2) };
  });

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let visible = false, active = false, frame = 0, previous = 0;
  let blinkTimer, glanceTimer, blinkStart = null;
  let pointer = null, measurePointer = false;
  let x = 0, y = 0, vx = 0, vy = 0, targetX = 0, targetY = 0;

  let paintedX = 0, paintedY = 0, paintedOpenness = 1;
  function paint(openness) {
    if (x !== paintedX || y !== paintedY) {
      // Project each pill with one rigid transform and a uniform scale.
      const cosX = Math.sqrt(1 - x * x), cosY = Math.sqrt(1 - y * y);
      const roll = (55 * Math.PI / 180) * x * y;
      const c = Math.cos(roll), s = Math.sin(roll);
      for (const eye of eyes) {
        const depth = eye.depth * cosX - eye.offset * x;
        const cx = center + radius * (eye.offset * cosX + eye.depth * x);
        const cy = eye.cy + radius * y * depth;
        const scale = Math.min(1, depth * cosY / eye.depth);
        const a = c * scale, b = s * scale;
        const tx = cx - a * eye.cx + b * eye.cy;
        const ty = cy - b * eye.cx - a * eye.cy;
        eye.rect.setAttribute("transform", `matrix(${a} ${b} ${-b} ${a} ${tx} ${ty})`);
      }
      paintedX = x;
      paintedY = y;
    }
    if (openness !== paintedOpenness) {
      for (const eye of eyes) {
        const height = eye.width + (eye.height - eye.width) * openness;
        eye.rect.setAttribute("y", eye.cy - height / 2);
        eye.rect.setAttribute("height", height);
      }
      paintedOpenness = openness;
    }
  }

  function wake() {
    if (active && !frame) frame = requestAnimationFrame(update);
  }

  function update(now) {
    frame = 0;
    if (measurePointer && pointer) {
      const box = avatar.getBoundingClientRect();
      const dx = pointer.x - box.left - box.width / 2;
      const dy = pointer.y - box.top - box.height / 2;
      const distance = Math.hypot(dx, dy);
      const reach = Math.max(60, Math.min(innerWidth, innerHeight) * .22);
      const turn = .46 * Math.tanh(distance / reach) / (distance || 1);
      targetX = dx * turn;
      targetY = dy * turn;
    }
    measurePointer = false;
    // Small integration steps keep the same spring response on 60 and 120 Hz displays.
    let dt = previous ? Math.min((now - previous) / 1000, .05) : 1 / 60;
    while (dt > 0) {
      const step = Math.min(dt, 1 / 120);
      vx += ((targetX - x) * 215 - vx * 18) * step;
      vy += ((targetY - y) * 215 - vy * 18) * step;
      x += vx * step;
      y += vy * step;
      dt -= step;
    }
    const moving = Math.hypot(targetX - x, targetY - y, vx / 15, vy / 15) > .0004;
    if (!moving) { x = targetX; y = targetY; vx = vy = 0; }
    let openness = 1;
    if (blinkStart !== null) {
      const t = Math.min(1, Math.max(0, (now - blinkStart) / 170));
      openness -= Math.sin(Math.PI * t) ** 2;
      if (t === 1) blinkStart = null;
    }
    paint(openness);
    previous = moving || blinkStart !== null ? now : 0;
    if (previous) wake();
  }

  function scheduleBlink() {
    blinkTimer = setTimeout(() => {
      blinkStart = performance.now();
      wake();
      scheduleBlink();
    }, 2400 + Math.random() * 2800);
  }

  function scheduleGlance() {
    glanceTimer = setTimeout(() => {
      if (!pointer) {
        targetX = (Math.random() - .5) * .32;
        targetY = (Math.random() - .5) * .20;
        wake();
      }
      scheduleGlance();
    }, 2300 + Math.random() * 1600);
  }

  function track(event) {
    if (event.pointerType === "touch") return;
    pointer = { x: event.clientX, y: event.clientY };
    refreshPointer();
  }

  function refreshPointer() {
    if (!pointer) return;
    measurePointer = true;
    wake();
  }

  function release() {
    pointer = null;
    targetX = targetY = 0;
    wake();
  }

  function sync() {
    const enabled = visible && !document.hidden && !reduced.matches;
    if (active === enabled) return;
    active = enabled;
    if (active) {
      window.addEventListener("pointermove", track, { passive: true });
      document.documentElement.addEventListener("pointerleave", release);
      window.addEventListener("blur", release);
      window.addEventListener("resize", refreshPointer);
      window.addEventListener("scroll", refreshPointer, { passive: true });
      scheduleBlink();
      scheduleGlance();
    } else {
      window.removeEventListener("pointermove", track);
      document.documentElement.removeEventListener("pointerleave", release);
      window.removeEventListener("blur", release);
      window.removeEventListener("resize", refreshPointer);
      window.removeEventListener("scroll", refreshPointer);
      clearTimeout(blinkTimer);
      clearTimeout(glanceTimer);
      cancelAnimationFrame(frame);
      frame = previous = x = y = vx = vy = 0;
      blinkStart = null;
      release();
      paint(1);
    }
  }

  const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); });
  observer.observe(avatar);
  reduced.addEventListener("change", sync);
  document.addEventListener("visibilitychange", sync);
  return () => {
    observer.disconnect();
    reduced.removeEventListener("change", sync);
    document.removeEventListener("visibilitychange", sync);
    visible = false;
    sync();
  };
}
