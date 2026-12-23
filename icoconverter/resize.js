const linear = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

function srgb(v) {
  return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
}

function lanczos(x) {
  if (Math.abs(x) < 1e-8) return 1;
  if (Math.abs(x) >= 3) return 0;
  const t = Math.PI * x;
  return 3 * Math.sin(t) * Math.sin(t / 3) / (t * t);
}

// Widen the filter when shrinking so that every source pixel contributes.
// Truncate and renormalize the kernel at the edges of the image.
function kernels(input, output) {
  const scale = input / output;
  const radius = Math.max(1, scale);
  return Array.from({ length: output }, (_, i) => {
    const center = (i + 0.5) * scale - 0.5;
    const first = Math.max(0, Math.ceil(center - 3 * radius));
    const last = Math.min(input - 1, Math.floor(center + 3 * radius));
    const weights = new Float32Array(last - first + 1);
    let sum = 0;
    for (let j = 0; j < weights.length; j++) {
      weights[j] = lanczos((first + j - center) / radius);
      sum += weights[j];
    }
    for (let j = 0; j < weights.length; j++) weights[j] /= sum;
    // Limit ringing to the range of the central lobe. This keeps sharp
    // strokes from acquiring dark outlines or bright specks on enlargement.
    const low = Math.max(first, Math.floor(center - radius) + 1);
    const high = Math.min(last, Math.ceil(center + radius) - 1);
    return { first, weights, low, high };
  });
}

// Transpose each pass so both convolutions read contiguous rows. Convert
// only one input row at a time, keeping large originals in byte storage.
function pass(pixels, width, height, target) {
  const filters = kernels(width, target);
  const result = new Float32Array(target * height * 4);
  const row = pixels instanceof Uint8ClampedArray ? new Float32Array(width * 4) : null;
  for (let y = 0; y < height; y++) {
    const start = y * width * 4;
    if (row) {
      for (let i = 0; i < row.length; i += 4) {
        const a = pixels[start + i + 3] / 255;
        row[i] = linear[pixels[start + i]] * a;
        row[i + 1] = linear[pixels[start + i + 1]] * a;
        row[i + 2] = linear[pixels[start + i + 2]] * a;
        row[i + 3] = a;
      }
    }
    const source = row || pixels;
    for (let x = 0; x < target; x++) {
      const { first, weights, low, high } = filters[x];
      const dest = (x * height + y) * 4;
      for (let channel = 0; channel < 4; channel++) {
        const offset = (row ? 0 : start) + channel;
        let value = 0;
        for (let i = 0; i < weights.length; i++) {
          value += source[offset + (first + i) * 4] * weights[i];
        }
        let min = source[offset + low * 4], max = min;
        for (let i = low + 1; i <= high; i++) {
          const sample = source[offset + i * 4];
          min = Math.min(min, sample);
          max = Math.max(max, sample);
        }
        result[dest + channel] = Math.max(min, Math.min(max, value));
      }
    }
  }
  return result;
}

function resize({ data, width, height }, size) {
  const scale = size / Math.max(width, height);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const rows = pass(data, width, height, w);
  return { width: w, height: h, data: pass(rows, height, w, h) };
}

function icon(source, size) {
  if (source.width === size && source.height === size) return source;
  const native = Math.max(source.width, source.height) === size;
  const { data, width, height } = native ? source : resize(source, size);
  const left = Math.floor((size - width) / 2);
  const top = Math.floor((size - height) / 2);
  const image = new ImageData(size, size);
  for (let y = 0; y < height; y++) {
    let dest = ((top + y) * size + left) * 4;
    // At native resolution only the transparent padding changes.
    if (native) {
      const start = y * width * 4;
      image.data.set(data.subarray(start, start + width * 4), dest);
      continue;
    }
    for (let x = 0; x < width; x++, dest += 4) {
      const src = (y * width + x) * 4;
      const a = data[src + 3];
      if (a < 0.5 / 255) continue;
      image.data[dest] = srgb(data[src] / a);
      image.data[dest + 1] = srgb(data[src + 1] / a);
      image.data[dest + 2] = srgb(data[src + 2] / a);
      image.data[dest + 3] = a * 255;
    }
  }
  return image;
}

// Integrate coverage over the exact footprint of each output pixel. Unlike
// a wider reconstruction kernel, this leaves grid-aligned SVG edges intact.
function resolveSvg({ data, width }, size) {
  const step = width / size;
  const image = new ImageData(size, size);
  let dest = 0;
  for (let y = 0; y < width; y += step) {
    for (let x = 0; x < width; x += step, dest += 4) {
      let r = 0, g = 0, b = 0, alpha = 0;
      for (let j = 0; j < step; j++) {
        let src = ((y + j) * width + x) * 4;
        for (let i = 0; i < step; i++, src += 4) {
          const a = data[src + 3];
          alpha += a;
          r += linear[data[src]] * a;
          g += linear[data[src + 1]] * a;
          b += linear[data[src + 2]] * a;
        }
      }
      image.data[dest + 3] = alpha / (step * step);
      if (!image.data[dest + 3]) continue;
      image.data[dest] = srgb(r / alpha);
      image.data[dest + 1] = srgb(g / alpha);
      image.data[dest + 2] = srgb(b / alpha);
    }
  }
  return image;
}

function rasterIcons(image, sizes) {
  // Share an oversampled linear-light master for large photos. Never
  // downsample a previously quantized icon to make the next smaller one.
  const limit = 4 * Math.max(...sizes);
  const source = Math.max(image.width, image.height) > limit ? resize(image, limit) : image;
  return sizes.map(size => icon(source, size));
}

self.onmessage = ({ data: { image, samples, sizes } }) => {
  const icons = samples
    ? samples.map((sample, i) => resolveSvg(sample, sizes[i]))
    : rasterIcons(image, sizes);
  self.postMessage(icons, icons.map(frame => frame.data.buffer));
};
