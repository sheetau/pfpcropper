// Four neighboring samples in the tetrahedron containing the input RGB.
export function applyFilter(source, out, { size, values, axis: { base, fraction } }) {
  const row = size * 3, plane = row * size, diagonal = 3 + row + plane;
  for (let i = 0; i < source.length; i += 4) {
    const r = source[i], g = source[i + 1], b = source[i + 2];
    const start = base[r] * 3 + base[g] * row + base[b] * plane;
    let hi = fraction[r], mid = fraction[g], lo = fraction[b];
    let first = 3, second = row, last = plane;
    if (hi < mid) { [hi, mid] = [mid, hi]; [first, second] = [second, first]; }
    if (mid < lo) { [mid, lo] = [lo, mid]; [second, last] = [last, second]; }
    if (hi < mid) { [hi, mid] = [mid, hi]; [first, second] = [second, first]; }
    for (let c = 0; c < 3; c++) {
      const j = start + c;
      out[i + c] = (1 - hi) * values[j] + (hi - mid) * values[j + first]
        + (mid - lo) * values[j + first + second] + lo * values[j + diagonal];
    }
    out[i + 3] = source[i + 3];
  }
}

export function blendFilter(base, filtered, out, percent) {
  const weight = percent / 100;
  for (let i = 0; i < base.length; i += 4) {
    for (let c = i; c < i + 3; c++) out[c] = base[c] + weight * (filtered[c] - base[c]);
    out[i + 3] = base[i + 3];
  }
}
