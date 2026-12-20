// Simulate past the crop so the square boundary doesn't shape the ink.
const SIDE = 56;
const MARGIN = 9;
const SIZE = SIDE + 2 * MARGIN;
const CELLS = SIZE * SIZE;
const STEPS = 48;

function smooth(start, end, value) {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

// Cancel the net flux through each cell by sharing it with its neighbours.
function project(u, v, passes) {
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < SIZE; i++) {
      v[i] = v[CELLS - 2 * SIZE + i] = 0;
      u[i * SIZE] = u[i * SIZE + SIZE - 2] = 0;
    }
    for (let y = 1; y < SIZE - 1; y++) {
      for (let i = y * SIZE + 1, end = i + SIZE - 2; i < end; i++) {
        const flux = (u[i] - u[i - 1] + v[i] - v[i - SIZE]) * 0.44;
        u[i] -= flux;
        u[i - 1] += flux;
        v[i] -= flux;
        v[i - SIZE] += flux;
      }
    }
  }
}

// Keep one strong edge per tile. Describe its neighbourhood at two scales
// using locally normalised luminance and coverage (including silhouettes).
function features(image) {
  const points = [];
  const light = new Float32Array(SIDE * SIDE);
  for (let i = 0; i < light.length; i++) {
    const p = i * 4;
    light[i] = 0.3 * image[p] + 0.6 * image[p + 1] + 0.1 * image[p + 2];
  }
  function edge(i, j) {
    return Math.abs(light[i] - light[j]) + Math.abs(image[i * 4 + 3] - image[j * 4 + 3]);
  }

  for (let row = 0; row < SIDE; row += 4) {
    for (let col = 0; col < SIDE; col += 4) {
      let best = 0.065, x, y;
      for (let v = Math.max(row, 1); v < Math.min(row + 4, SIDE - 1); v++) {
        for (let u = Math.max(col, 1); u < Math.min(col + 4, SIDE - 1); u++) {
          const i = v * SIDE + u;
          const score = edge(i - 1, i + 1) + edge(i - SIDE, i + SIDE);
          if (score > best) {
            x = u;
            y = v;
            best = score;
          }
        }
      }
      if (x === undefined) continue;
      const patch = [];
      let luma = 0, alpha = 0;
      for (const dy of [-6, -2, 0, 2, 6]) {
        for (const dx of [-6, -2, 0, 2, 6]) {
          const i = Math.max(0, Math.min(SIDE - 1, y + dy)) * SIDE + Math.max(0, Math.min(SIDE - 1, x + dx));
          patch.push(light[i], image[i * 4 + 3]);
          luma += light[i];
          alpha += image[i * 4 + 3];
        }
      }
      let norm = 0;
      for (let k = 0; k < patch.length; k++) {
        patch[k] -= (k % 2 ? alpha : luma) / 25;
        norm += patch[k] ** 2;
      }
      if (norm < 0.012) continue;
      norm = Math.sqrt(norm);
      for (let k = 0; k < patch.length; k++) patch[k] /= norm;
      points.push({ x, y, patch, luma: luma / 25, cost: Infinity });
    }
  }
  return points;
}

function correspond(before, after) {
  const from = features(before), to = features(after);
  for (const a of from) {
    for (const b of to) {
      const distance = ((a.x - b.x) ** 2 + (a.y - b.y) ** 2) / (SIDE * SIDE);
      if (distance > 0.25) continue;
      let dot = 0;
      for (let k = 0; k < a.patch.length; k++) dot += a.patch[k] * b.patch[k];
      const cost = 1 - dot + 0.85 * distance + 0.15 * (a.luma - b.luma) ** 2;
      if (cost < a.cost) {
        a.cost = cost;
        a.match = b;
      }
      if (cost < b.cost) {
        b.cost = cost;
        b.match = a;
      }
    }
  }

  // Only use matches that agree in both directions.
  const matches = [];
  for (const a of from) {
    const b = a.match;
    if (b?.match !== a || a.cost > 0.48) continue;
    matches.push({ x: a.x + MARGIN, y: a.y + MARGIN, dx: b.x - a.x, dy: b.y - a.y,
      weight: 1 - smooth(0.045, 0.48, a.cost) });
  }
  // Isolated edge matches are ambiguous. Neighbouring features moving
  // together support a local translation, even if the colour changes.
  for (const a of matches) {
    let support = 0, sumX = 0, sumY = 0;
    for (const b of matches) {
      if (a === b) continue;
      const r2 = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
      const error = (a.dx - b.dx) ** 2 + (a.dy - b.dy) ** 2;
      const w = b.weight * Math.exp(-r2 / 190 - error / 12);
      support += w;
      sumX += w * b.dx;
      sumY += w * b.dy;
    }
    a.reliability = smooth(0.12, 2.25, support);
    a.tx = (a.dx + sumX) / (1 + support);
    a.ty = (a.dy + sumY) / (1 + support);
  }
  return matches;
}

// If the same shift is visible across the crop, extend it through
// low-contrast areas where there are no landmarks of their own.
function commonShift(matches) {
  const reliable = matches.filter(point => point.reliability > 0.5);
  if (reliable.length < 8) return null;
  const median = key => reliable.map(pt => pt[key]).sort((a, b) => a - b)[reliable.length >> 1];
  const dx = median("tx"), dy = median("ty");
  let x = 0, y = 0, count = 0;
  const tiles = new Set();
  for (const pt of reliable) {
    if (Math.hypot(pt.tx - dx, pt.ty - dy) > 1.8) continue;
    x += pt.tx;
    y += pt.ty;
    count++;
    tiles.add(Math.floor(pt.x * 3 / SIZE) + 3 * Math.floor(pt.y * 3 / SIZE));
  }
  return tiles.size >= 5 && count >= reliable.length * 0.72 ? { x: x / count, y: y / count } : null;
}

// Move each matched point along its own path. Interpolate the surrounding
// motion locally so independent objects can travel in opposite directions.
function guide(matches, shift, t, xFlow, yFlow, weight, total) {
  xFlow.fill(shift?.x ?? 0);
  yFlow.fill(shift?.y ?? 0);
  weight.fill(shift ? 2.1 : 0);
  total.fill(shift ? 1 : 0);
  const radius = 19;
  for (const point of matches) {
    if (point.reliability < 0.02) continue;
    const x = point.x + point.tx * t, y = point.y + point.ty * t;
    for (let v = Math.max(0, Math.ceil(y - radius)); v < Math.min(SIZE, y + radius); v++) {
      for (let u = Math.max(0, Math.ceil(x - radius)); u < Math.min(SIZE, x + radius); u++) {
        const k = 1 - ((u - x) ** 2 + (v - y) ** 2) / (radius * radius);
        if (k <= 0) continue;
        const i = v * SIZE + u;
        const support = point.weight * (0.02 + 0.98 * point.reliability) * k * k * k;
        // Narrower weights for displacement keep adjacent motions separate.
        const k4 = k * k * k * k;
        const k8 = k4 * k4;
        const k16 = k8 * k8;
        const w = support * k16 * k16;
        weight[i] += support;
        total[i] += w;
        xFlow[i] += w * point.tx;
        yFlow[i] += w * point.ty;
      }
    }
  }
}

// The strongest changes in the two crops supply the free ink. Pool the
// difference before picking centres to avoid responding to single pixels.
function createInlets(before, after, matches, shift) {
  const forceX = new Float32Array(CELLS), forceY = new Float32Array(CELLS);
  const strength = new Float32Array(CELLS);
  const regions = [];
  for (let y = 0; y < SIDE; y += 8) {
    for (let x = 0; x < SIDE; x += 8) {
      let change = 0, cx = 0, cy = 0;
      for (let v = y; v < y + 8; v++) {
        for (let u = x; u < x + 8; u++) {
          const p = (v * SIDE + u) * 4;
          let diff = 0;
          for (let c = 0; c < 4; c++) diff += (before[p + c] - after[p + c]) ** 2;
          diff = Math.sqrt(diff);
          cx += diff * u;
          cy += diff * v;
          change += diff;
        }
      }
      if (!change) continue;
      const dist = Math.hypot(x + 4 - SIDE / 2, y + 4 - SIDE / 2) / SIDE;
      regions.push({ x: MARGIN + cx / change, y: MARGIN + cy / change,
        change: change / 64 * (1 - 0.77 * smooth(0.25, 0.66, dist)) });
    }
  }
  // Relative contrast also lets small colour changes set the ink in motion.
  const peak = Math.max(0, ...regions.map(region => region.change));
  for (let n = 0; n < 5 && regions.length; n++) {
    const region = regions.reduce((a, b) => a.change > b.change ? a : b);
    const { x, y, change } = region;
    if (change < peak * 0.045) break;
    let dx = ((SIZE - 1) * 0.5 - x) * 0.3;
    let dy = ((SIZE - 1) * 0.5 - y) * 0.3;
    for (const pt of matches) {
      const w = pt.weight * Math.exp(-((pt.x - x) ** 2 + (pt.y - y) ** 2) / 140);
      dx += w * (pt.dx - (shift?.x ?? 0));
      dy += w * (pt.dy - (shift?.y ?? 0));
    }
    const power = 0.64 * smooth(0, Math.min(0.44, peak * 0.72), change) / Math.max(1, Math.hypot(dx, dy));
    for (let i = 0; i < CELLS; i++) {
      const r2 = (i % SIZE - x) ** 2 + (Math.floor(i / SIZE) - y) ** 2;
      const w = power * Math.exp(-r2 / 93);
      forceX[i] += dx * w;
      forceY[i] += dy * w;
    }
    for (const other of regions) {
      const r2 = (other.x - x) ** 2 + (other.y - y) ** 2;
      other.change *= smooth(50, 650, r2);
    }
  }
  project(forceX, forceY, 80);
  for (let i = 0; i < CELLS; i++) {
    const x = Math.max(0, Math.min(SIDE - 1, i % SIZE - MARGIN));
    const y = Math.max(0, Math.min(SIDE - 1, Math.floor(i / SIZE) - MARGIN));
    const p = (y * SIDE + x) * 4;
    let diff = 0;
    for (let c = 0; c < 4; c++) diff += (before[p + c] - after[p + c]) ** 2;
    strength[i] = 0.065 * smooth(0, 1, diff) + 0.935 * smooth(0, 0.26, Math.hypot(forceX[i], forceY[i])) ** 1.65;
  }
  return { forceX, forceY, strength };
}

// The pan can uncover pixels that only exist in one of the two crops.
function uncovered(x, y, shift, t) {
  const edge = Math.max(Math.abs(x + shift.x * t), Math.abs(y + shift.y * t)) - SIDE / 2;
  return smooth(-3, 2, edge) * smooth(0, 0.19, Math.abs(t));
}

function createPaths(before, after) {
  const matches = correspond(before, after);
  const shift = commonShift(matches);
  const { forceX, forceY, strength } = createInlets(before, after, matches, shift);
  const dx = new Float32Array(CELLS), dy = new Float32Array(CELLS);
  const support = new Float32Array(CELLS), total = new Float32Array(CELLS);
  let u = new Float32Array(CELLS), v = new Float32Array(CELLS);
  let nextU = new Float32Array(CELLS), nextV = new Float32Array(CELLS);
  const flow = new Float32Array(CELLS * STEPS * 2);
  const morph = new Float32Array(flow.length);
  // Let the ink start spreading before the two shapes move together.
  const progress = step => smooth(0.1, 0.9, step / STEPS);

  for (let step = 0; step < STEPS; step++) {
    const t = (step + 0.5) / STEPS;
    const speed = (0.29 + 0.18 * smooth(0, 0.44, t)) * (1 - smooth(0.5, 1, t));
    const force = 0.54 * (1 - smooth(0.19, 0.54, t));
    for (let i = 0; i < CELLS; i++) {
      const x = Math.max(0, Math.min(SIZE - 1.001, i % SIZE - speed * u[i]));
      const y = Math.max(0, Math.min(SIZE - 1.001, Math.floor(i / SIZE) - speed * v[i]));
      const ix = x | 0, iy = y | 0;
      const j = iy * SIZE + ix;
      const fx = x - ix, fy = y - iy;
      const a = (1 - fx) * (1 - fy), b = fx * (1 - fy);
      const c = (1 - fx) * fy, d = fx * fy;
      nextU[i] = force * forceX[i] + a * u[j] + b * u[j + 1] + c * u[j + SIZE] + d * u[j + SIZE + 1];
      nextV[i] = force * forceY[i] + a * v[j] + b * v[j + 1] + c * v[j + SIZE] + d * v[j + SIZE + 1];
    }
    [u, nextU] = [nextU, u];
    [v, nextV] = [nextV, v];
    project(u, v, 8);
    guide(matches, shift, progress(step + 0.5), dx, dy, support, total);
    for (let i = 0; i < CELLS; i++) {
      const p = (step * CELLS + i) * 2;
      const motion = speed * (0.18 + 0.82 * smooth(0, 0.15, speed * (u[i] * u[i] + v[i] * v[i])));
      const trust = smooth(0.06, 1.35, support[i]);
      const scale = trust / Math.max(total[i], 1e-12);
      morph[p] = dx[i] * scale;
      morph[p + 1] = dy[i] * scale;
      const drift = motion * (1 - 0.45 * trust);
      flow[p] = drift * u[i];
      flow[p + 1] = drift * v[i];
    }
  }

  // XY stores the displacement to the photograph, Z the accumulated
  // travel and shear, and W the concentration entering the old ink.
  function trace(direction) {
    const paths = new Float32Array((STEPS + 1) * CELLS * 4);
    for (let n = 0; n < STEPS; n++) {
      const step = direction > 0 ? n : STEPS - n - 1;
      const t = (step + 0.5) / STEPS;
      const prev = (direction > 0 ? step : step + 1) * CELLS;
      const dest = prev + direction * CELLS;
      const advance = progress(step + 1) - progress(step);
      const supply = 0.127 * smooth(0.02, 0.32, t);
      const spread = 0.435 * smooth(0.24, 0.69, t);
      const diffusion = 0.012 * Math.sin(Math.PI * t);
      for (let i = 0; i < CELLS; i++) {
        const f = (step * CELLS + i) * 2;
        const dx = -direction * flow[f], dy = -direction * flow[f + 1];
        const x = Math.max(0, Math.min(SIZE - 1.001, i % SIZE + dx - direction * advance * morph[f]));
        const y = Math.max(0, Math.min(SIZE - 1.001, Math.floor(i / SIZE) + dy - direction * advance * morph[f + 1]));
        const ix = x | 0, iy = y | 0;
        const fx = x - ix, fy = y - iy;
        const a = (1 - fx) * (1 - fy), b = fx * (1 - fy);
        const c = (1 - fx) * fy, d = fx * fy;
        const p = (dest + i) * 4;
        for (let k = 0; k < 4; k++) {
          const j = (prev + iy * SIZE + ix) * 4 + k;
          paths[p + k] = a * paths[j] + b * paths[j + 4] + c * paths[j + SIZE * 4] + d * paths[j + SIZE * 4 + 4];
        }
        paths[p] += dx / SIDE;
        paths[p + 1] += dy / SIDE;
        const right = i % SIZE === SIZE - 1 ? f : f + 2;
        const down = i >= CELLS - SIZE ? f : f + 2 * SIZE;
        const xx = flow[right] - flow[f], yy = flow[down + 1] - flow[f + 1];
        const xy = flow[right + 1] - flow[f + 1] + flow[down] - flow[f];
        const shear = Math.sqrt(xx * xx + yy * yy + 0.5 * xy * xy);
        paths[p + 2] += (Math.sqrt(dx * dx + dy * dy) + 2.45 * shear) / SIDE;
        paths[p + 2] += diffusion * (0.22 + 0.64 * Math.sqrt(strength[i]));
        if (direction > 0) {
          const j = (prev + i) * 4 + 3;
          const edge = i < SIZE || i >= CELLS - SIZE || i % SIZE === 0 || i % SIZE === SIZE - 1;
          const average = edge ? paths[j] :
            (paths[j - 4] + paths[j + 4] + paths[j - 4 * SIZE] + paths[j + 4 * SIZE]) * 0.25;
          const ink = paths[p + 3] * 0.84 + 0.16 * average;
          paths[p + 3] = ink + (1 - ink) * (supply * (0.005 + strength[i]) + spread * ink);
        }
      }
    }
    // Apply the measured correspondence once, after transport. Repeatedly
    // snapping a path to its landmark would erase the accumulated ink drift.
    for (let n = 1; n <= STEPS; n++) {
      const step = direction > 0 ? n - 1 : STEPS - n;
      const frame = direction > 0 ? n : STEPS - n;
      const amount = progress(n);
      const offset = -direction * amount / SIDE;
      for (let i = 0; i < CELLS; i++) {
        const p = (frame * CELLS + i) * 4;
        const f = (step * CELLS + i) * 2;
        paths[p] += morph[f] * offset;
        paths[p + 1] += morph[f + 1] * offset;
        if (shift && direction > 0) {
          const x = i % SIZE - (SIZE - 1) / 2, y = Math.floor(i / SIZE) - (SIZE - 1) / 2;
          const coverage = uncovered(x, y, shift, -amount) - uncovered(x, y, shift, 1 - amount);
          paths[p + 3] += Math.abs(coverage) * ((coverage > 0 ? 1 : 0) - paths[p + 3]);
        }
      }
    }
    return paths;
  }
  const origin = trace(1), destination = trace(-1);
  // Flag folds in the unused fourth channel of the reverse map. Looking
  // across several cells keeps the boundary smooth as it moves.
  function difference(i, stride) {
    return (morph[i + stride] - morph[i - stride]) ** 2 +
      (morph[i + stride + 1] - morph[i - stride + 1]) ** 2;
  }
  for (let step = 1; step < STEPS; step++) {
    for (let i = SIZE * 2; i < CELLS - SIZE * 2; i++) {
      if (i % SIZE < 2 || i % SIZE >= SIZE - 2) continue;
      const f = (step * CELLS + i) * 2;
      const stretch = Math.sqrt(difference(f, 4) + difference(f, 4 * SIZE));
      destination[2 * f + 3] = smooth(2.5, 8, stretch);
    }
  }
  return [origin, destination];
}

function premultiply(pixels) {
  const image = new Float32Array(pixels.length);
  for (let p = 0; p < pixels.length; p += 4) {
    const alpha = pixels[p + 3] / 255;
    for (let c = 0; c < 3; c++) image[p + c] = alpha * pixels[p + c] / 255;
    image[p + 3] = alpha;
  }
  return image;
}

self.postMessage({ side: SIDE });
self.onmessage = ({ data: { before, after, id } }) => {
  const paths = createPaths(premultiply(before), premultiply(after));
  self.postMessage({ id, paths, size: SIZE, side: SIDE, steps: STEPS }, paths.map(path => path.buffer));
};
