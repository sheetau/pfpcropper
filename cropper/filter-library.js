import { presets } from "./filter-presets.js";

// Red varies fastest in each RGB grid. All three channels share the same
// sRGB input domain, so they can reuse the same 256 interpolation coordinates.
function makeAxis(size) {
  const base = new Uint16Array(256);
  const fraction = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const position = i / 255 * (size - 1);
    base[i] = Math.min(size - 2, Math.floor(position));
    fraction[i] = position - base[i];
  }
  return { base, fraction };
}

export async function loadFilters(signal) {
  const response = await fetch(new URL("./filter-colors.bin", import.meta.url), { signal });
  if (!response.ok) throw Error("Filter colors unavailable");
  const buffer = await response.arrayBuffer();
  const length = presets.reduce((total, [, size]) => total + 3 * size ** 3, 0);
  if (buffer.byteLength !== length * Float32Array.BYTES_PER_ELEMENT) throw Error("Incomplete filter colors");

  const colors = new Float32Array(buffer);
  const library = new Map();
  const axes = new Map();
  let offset = 0;
  for (const [name, size] of presets) {
    const end = offset + 3 * size ** 3;
    if (!axes.has(size)) axes.set(size, makeAxis(size));
    library.set(name, { size, axis: axes.get(size), values: colors.subarray(offset, end) });
    offset = end;
  }
  return library;
}
