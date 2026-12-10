const svgNamespace = "http://www.w3.org/2000/svg";
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

function spring(value = 0) {
  return { value, velocity: 0 };
}

function advance(s, target, frequency, damping, dt) {
  s.velocity += ((target - s.value) * frequency ** 2 - 2 * damping * frequency * s.velocity) * dt;
  s.value += s.velocity * dt;
}

// Trace a bowed edge with a smooth, compact protrusion for the pointer. Both
// curves have horizontal tangents at their ends, including when the tip is flat.
function edge(from, to, y, bow, tip, halfBase, depth) {
  const length = to - from;
  if (Math.abs(length) < .01) return `L ${to} ${y}`;
  const stops = [0, .5, 1];
  if (depth) {
    for (const x of [tip - halfBase, tip, tip + halfBase]) stops.push(clamp((x - from) / length, 0, 1));
    stops.sort((a, b) => a - b);
  }
  let path = "", lastX = from, lastY = y, lastSlope = 0;
  for (const t of stops) {
    const x = from + length * t;
    if (x === lastX) continue;
    const d = clamp((x - tip) / halfBase, -1, 1);
    const a = Math.abs(d);
    const height = y + bow * 16 * (t * (1 - t)) ** 2 + depth * (1 - a) ** 2 * (1 + 2 * a);
    const slope = bow * 32 * t * (1 - t) * (1 - 2 * t) / length - depth * 6 * d * (1 - a) / halfBase;
    const dx = (x - lastX) / 3;
    path += `C ${lastX + dx} ${lastY + dx * lastSlope} ${x - dx} ${height - dx * slope} ${x} ${height}`;
    lastX = x;
    lastY = height;
    lastSlope = slope;
  }
  return path;
}

export function setupHintMotion(tip, signal) {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const svg = document.createElementNS(svgNamespace, "svg");
  const path = document.createElementNS(svgNamespace, "path");
  path.id = "control-hint-outline";
  const clip = document.createElementNS(svgNamespace, "clipPath");
  clip.id = "control-hint-contour";
  const use = document.createElementNS(svgNamespace, "use");
  use.setAttribute("href", "#" + path.id);
  clip.append(use);
  svg.classList.add("hint-shape");
  svg.setAttribute("aria-hidden", "true");
  svg.append(clip, path);
  tip.prepend(svg);
  const strokeWidth = parseFloat(getComputedStyle(svg).strokeWidth);

  const x = spring(), y = spring(), width = spring(), height = spring();
  const bendX = spring(), bendY = spring(), pointer = spring();
  let target, frame = 0, lastTime = 0, retracting = false, attachment = .5;

  function paint() {
    const { gap, radius, anchorX, viewportWidth, viewportHeight } = target;
    const inset = strokeWidth / 2;
    const stretchX = Math.tanh(Math.abs(x.velocity) / 1000);
    const stretchY = Math.tanh(Math.abs(y.velocity) / 1000);
    const w = clamp(width.value * (1 + .18 * stretchX - .06 * stretchY), gap * 2, viewportWidth - gap * 2);
    const h = Math.max(gap * 2, height.value * (1 + .14 * stretchY - .10 * stretchX));
    // Give even a horizontal transfer a shallow arc. The lettering travels
    // with the surface but never inherits the stretch or the bend.
    const lift = h * .23 * stretchX;
    const left = clamp(x.value - w / 2, gap, viewportWidth - gap - w);
    const top = clamp(y.value - h / 2 - lift, gap, viewportHeight - gap - h);
    tip.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    tip.style.width = w + "px";
    tip.style.height = h + "px";

    const right = w - inset, bottom = h - inset;
    const r = Math.min(radius, h / 3, w / 6);
    const maxCorner = Math.min(w / 4, h / 2) - inset;
    const rl = clamp(r + bendX.value, r * .4, maxCorner);
    const rr = clamp(r - bendX.value, r * .4, maxCorner);
    const a = inset + rl, b = right - rr;
    const halfBase = Math.max(.01, Math.min(gap, (b - a) / 2));
    if (!retracting) attachment = (anchorX - left) / w;
    const tipX = clamp(w * attachment, a + halfBase, b - halfBase);
    const depth = pointer.value * gap * .75;
    const bow = bendY.value;
    path.setAttribute("d",
      `M ${a} ${inset}` + edge(a, b, inset, bow, tipX, halfBase, Math.min(0, depth)) +
      `Q ${right} ${inset} ${right} ${inset + r} V ${bottom - r} Q ${right} ${bottom} ${b} ${bottom}` +
      edge(b, a, bottom, bow, tipX, halfBase, Math.max(0, depth)) +
      `Q ${inset} ${bottom} ${inset} ${bottom - r} V ${inset + r} Q ${inset} ${inset} ${a} ${inset} Z`
    );
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function settle() {
    stop();
    if (!target) return;
    for (const [s, value] of [[x, target.x], [y, target.y], [width, target.w], [height, target.h],
      [bendX, 0], [bendY, 0], [pointer, target.side]]) {
      s.value = value;
      s.velocity = 0;
    }
    retracting = false;
    paint();
  }

  function tick(now) {
    let remaining = Math.min((now - lastTime) / 1000, .064);
    lastTime = now;
    while (remaining > 0) {
      const dt = Math.min(remaining, 1 / 120);
      advance(x, target.x, 25, .72, dt);
      advance(y, target.y, 25, .72, dt);
      advance(width, target.w, 24, .74, dt);
      advance(height, target.h, 24, .74, dt);
      const cap = Math.min(width.value, height.value);
      advance(bendX, cap * .25 * Math.tanh(x.velocity / 440), 27, .70, dt);
      advance(bendY, cap * .20 * Math.tanh(y.velocity / 360), 27, .70, dt);
      if (retracting && Math.abs(pointer.value) < .025) {
        pointer.value = pointer.velocity = 0;
        if (Math.hypot(x.value - target.x, y.value - target.y) < target.gap &&
            Math.hypot(x.velocity, y.velocity) < 140) retracting = false;
      }
      advance(pointer, retracting ? 0 : target.side, retracting ? 62 : 32, retracting ? .82 : .52, dt);
      remaining -= dt;
    }
    const atRest = (s, goal) => Math.abs(s.value - goal) < .025 && Math.abs(s.velocity) < .4;
    if (atRest(x, target.x) && atRest(y, target.y) && atRest(width, target.w) && atRest(height, target.h) &&
        atRest(bendX, 0) && atRest(bendY, 0) && atRest(pointer, target.side)) return settle();
    paint();
    frame = requestAnimationFrame(tick);
  }

  reducedMotion.addEventListener("change", settle, { signal });
  return {
    strokeWidth,
    place(next, switching) {
      target = next;
      if (reducedMotion.matches || (!switching && !frame)) return settle();
      if (switching) retracting = true;
      if (frame) return;
      lastTime = performance.now();
      frame = requestAnimationFrame(tick);
    },
    stop,
  };
}
