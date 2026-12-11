// Natural cubic spline adapted from towavue (Copyright 2026 sheetau, Apache-2.0).
// See shared/licenses/Apache-2.0.txt.
export const IDENTITY_CURVE = [[0, 0], [255, 255]];
export const MAX_CURVE_POINTS = 16;

// The graph and pixel transform share the same samples for each immutable edit.
const samples = new WeakMap();
export function sampleCurve(points) {
  if (samples.has(points)) return samples.get(points);
  const last = points.length - 1;
  const diagonal = new Float64Array(points.length);
  const upper = new Float64Array(points.length);
  const second = new Float64Array(points.length);
  diagonal[0] = 1;
  for (let i = 1; i < last; i++) {
    const [x0, y0] = points[i - 1], [x, y] = points[i], [x1, y1] = points[i + 1];
    const left = x - x0, right = x1 - x;
    const factor = left / diagonal[i - 1];
    diagonal[i] = 2 * (left + right) - factor * upper[i - 1];
    upper[i] = right;
    second[i] = 6 * ((y1 - y) / right - (y - y0) / left) - factor * second[i - 1];
  }
  for (let i = last - 1; i > 0; i--) {
    second[i] = (second[i] - upper[i] * second[i + 1]) / diagonal[i];
  }
  let segment = 0;
  const curve = Float64Array.from({ length: 256 }, (_, x) => {
    if (x <= points[0][0]) return points[0][1];
    if (x >= points[last][0]) return points[last][1];
    while (x > points[segment + 1][0]) segment++;
    const [x0, y0] = points[segment], [x1, y1] = points[segment + 1];
    const width = x1 - x0, b = (x - x0) / width, a = 1 - b;
    const bend = ((a ** 3 - a) * second[segment] + (b ** 3 - b) * second[segment + 1]) * width ** 2 / 6;
    return Math.max(0, Math.min(255, a * y0 + b * y1 + bend));
  });
  samples.set(points, curve);
  return curve;
}
