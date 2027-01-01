export const filterOrder = [
  null, "C4", "C5", "V1", "L1", "S1", "K1", "T1", "K2", "T2",
  "K3", "M1", "M2", "C6", "A1", "V2", "G1", "CG2",
];

let library;

export async function loadFilters(signal) {
  if (library) return library;
  const response = await fetch(new URL("./colors.wasm", import.meta.url), { signal });
  if (!response.ok) throw Error("Filter engine unavailable");
  const { module, instance } = response.headers.get("Content-Type") === "application/wasm"
    ? await WebAssembly.instantiateStreaming(response)
    : await WebAssembly.instantiate(await response.arrayBuffer());
  signal?.throwIfAborted();
  const [manifest] = WebAssembly.Module.customSections(module, "presets");
  const names = JSON.parse(new TextDecoder().decode(manifest));
  const { memory, init, capacity, render } = instance.exports;
  const pixels = new Uint8ClampedArray(memory.buffer, init(), capacity());
  const filters = new Map(names.map((name, index) => [name, { pixels, render, index }]));
  if (filterOrder.slice(1).some(name => !filters.has(name))) throw Error("Incomplete filter engine");
  library = filters;
  return library;
}

// One bounded scratch buffer serves thumbnails, previews and in-place exports.
export function applyFilter(source, out, { pixels, render, index }) {
  for (let i = 0; i < source.length; i += pixels.length) {
    const chunk = source.subarray(i, i + pixels.length);
    pixels.set(chunk);
    render(index, chunk.length);
    out.set(pixels.subarray(0, chunk.length), i);
  }
}

export function blendFilter(base, filtered, out, percent) {
  const weight = percent / 100;
  for (let i = 0; i < base.length; i += 4) {
    for (let c = i; c < i + 3; c++) out[c] = base[c] + weight * (filtered[c] - base[c]);
    out[i + 3] = base[i + 3];
  }
}
