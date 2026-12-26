import { listen, onLeave } from "../shared/lifecycle.js";

function advanceSpring(spring, dt, stiffness, damping) {
  spring.velocity += ((spring.target - spring.position) * stiffness - spring.velocity * damping) * dt;
  spring.position += spring.velocity * dt;
}

// Positions are measured in half-gaps. The labels never move.
export function setupSizeMotion(container, cells) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const edges = cells.flatMap(({ label }) => ["left", "right"].map(side => ({
    label, side, velocity: 0,
  })));
  const heights = cells.map(() => ({ velocity: 0 }));
  let selection, runs, halfHeight, lastTime, frame = 0;

  function rest() {
    cancelAnimationFrame(frame);
    frame = 0;
    for (const edge of edges) {
      edge.position = edge.target;
      edge.velocity = 0;
      edge.label.style.removeProperty("--" + edge.side);
    }
    heights.forEach((height, i) => {
      height.position = height.target = selection[i] ? 0 : 2;
      height.velocity = 0;
      cells[i].label.style.removeProperty("--move-scale-y");
    });
  }

  function step({ start, end }, dt) {
    const left = edges[start * 2], right = edges[end * 2 - 1];
    let impact = 0, speed = 0;
    for (let i = start * 2; i < end * 2; i++) {
      const edge = edges[i];
      if (edge.position === edge.target && !edge.velocity) continue;
      advanceSpring(edge, dt, 285, 13);
      speed = Math.max(speed, Math.abs(edge.velocity));
      if (!edge.target && edge.position <= 0) {
        // Stop at contact. The closing speed now compresses the whole run.
        impact = Math.max(impact, -edge.velocity);
        edge.position = edge.velocity = 0;
      }
    }
    if (impact) {
      left.velocity = Math.min(72, left.velocity + impact * 6);
      right.velocity = Math.min(72, right.velocity + impact * 6);
      // Equal-width cells share their vertical momentum once joined.
      let position = 0, velocity = 0;
      for (let i = start; i < end; i++) {
        position += heights[i].position;
        velocity += heights[i].velocity;
      }
      for (let i = start; i < end; i++) {
        heights[i].position = position / (end - start);
        heights[i].velocity = velocity / (end - start);
      }
    }

    // Fast edges stretch the surface. As the ends recoil inwards the same
    // material bulges vertically, following the Merger mark's inverse scale.
    const compression = left.position + right.position - 2;
    const stretch = Math.min(.14, speed * .0014);
    const scaleX = 1 + stretch - .21 * Math.tanh(compression / 4);
    const lift = halfHeight * (1 / Math.sqrt(scaleX) - 1);
    for (let i = start; i < end; i++) {
      const height = heights[i];
      height.target = (selection[i] ? 0 : 2) - lift;
      advanceSpring(height, dt, 900, 36);
    }
  }

  function paint(now) {
    let elapsed = Math.min((now - lastTime) / 1000, .064);
    lastTime = now;
    while (elapsed > 0) {
      const dt = Math.min(elapsed, 1 / 120);
      for (const run of runs) step(run, dt);
      elapsed -= dt;
    }
    const moving = spring => Math.abs(spring.position - spring.target) > .01 ||
      Math.abs(spring.velocity) > .2;
    if (!edges.some(moving) && !heights.some(moving)) {
      rest();
      return;
    }
    draw();
    frame = requestAnimationFrame(paint);
  }

  function draw() {
    for (const edge of edges) {
      edge.label.style.setProperty("--" + edge.side, Math.max(0, edge.position));
    }
    heights.forEach(({ position }, i) => {
      const base = selection[i] ? halfHeight : halfHeight - 2;
      cells[i].label.style.setProperty("--move-scale-y", (halfHeight - position) / base);
    });
  }

  onLeave(rest);
  listen(reduced, "change", rest);
  return next => {
    runs = [];
    for (let start = 0; start < cells.length;) {
      let end = start + 1;
      if (next[start]) {
        while (next[end]) end++;
      }
      const first = start * 2, last = end * 2 - 1;
      runs.push({ start, end });
      for (let i = first; i <= last; i++) {
        const edge = edges[i];
        const outer = i === first || i === last;
        const target = outer ? 1 : 0;
        if (edge.target !== target) {
          edge.velocity = outer ? 90 : -12;
          edge.target = target;
          edge.label.classList.toggle("joined-" + edge.side, !outer);
        } else if (outer && selection) {
          const index = i === first ? start : end - 1;
          if (selection[index] !== next[index]) {
            edge.velocity = next[start] && end - start > 1 ? -28 : 42;
          }
        }
      }
      start = end;
    }
    const initial = !selection;
    selection = next;
    if (initial || reduced.matches) {
      rest();
      return;
    }
    if (!frame) {
      const gap = parseFloat(getComputedStyle(container).columnGap);
      halfHeight = container.getBoundingClientRect().height / gap;
      if (!Number.isFinite(halfHeight) || halfHeight <= 2) return rest();
      lastTime = performance.now();
      frame = requestAnimationFrame(paint);
    }
    // Retain the current painted height when a drag changes the base size.
    draw();
  };
}
