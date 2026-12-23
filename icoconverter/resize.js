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

// Mitchell–Netravali with B = C = 1/3.
function mitchell(value) {
  const x = Math.abs(value);
  if (x >= 2) return 0;
  return x < 1
    ? ((21 * x - 36) * x * x + 16) / 18
    : (((-7 * x + 36) * x - 60) * x + 32) / 18;
}

const encoded = Float32Array.from({ length: 256 }, (_, i) => i / 255);
const detail = { kernel: lanczos, support: 3, decode: linear, encode: srgb };
const smoothOpaque = { kernel: lanczos, support: 3, decode: encoded, encode: v => v * 255 };
const smoothAlpha = { ...smoothOpaque, kernel: mitchell, support: 2 };

// Widen the filter when shrinking so that every source pixel contributes.
// Truncate and renormalize the kernel at the edges of the image.
function kernels(input, output, span, method) {
  const scale = input / span;
  const radius = Math.max(1, scale);
  return Array.from({ length: output }, (_, i) => {
    // A centered image can end partway through a pixel. Weight just that
    // part of the pixel, leaving the rest transparent.
    const offset = i + 0.5 - output / 2;
    const coverage = Math.min(1, (span + 1) / 2 - Math.abs(offset));
    if (coverage <= 0) return null;
    const position = offset * scale + (input - 1) / 2;
    const center = method === detail ? Math.max(0, Math.min(input - 1, position)) : position;
    const first = Math.max(0, Math.ceil(center - method.support * radius));
    const last = Math.min(input - 1, Math.floor(center + method.support * radius));
    const weights = new Float32Array(last - first + 1);
    let sum = 0;
    for (let j = 0; j < weights.length; j++) {
      weights[j] = method.kernel((first + j - center) / radius);
      sum += weights[j];
    }
    for (let j = 0; j < weights.length; j++) weights[j] *= coverage / sum;
    // Limit ringing to the range of the central lobe. This keeps sharp
    // strokes from acquiring dark outlines or bright specks on enlargement.
    const low = Math.max(first, Math.floor(center - radius) + 1);
    const high = Math.min(last, Math.ceil(center + radius) - 1);
    return { first, weights, low, high, coverage };
  });
}

// Convert one scanline at a time, keeping large originals in byte storage.
function pass(pixels, width, height, filters, method, axis) {
  const target = filters.length;
  const { decode } = method;
  const result = new Float32Array(target * height * 4);
  const vertical = axis === "vertical";
  const bytes = pixels instanceof Uint8ClampedArray;
  const row = bytes || vertical ? new Float32Array(width * 4) : null;
  for (let y = 0; y < height; y++) {
    const start = y * (vertical ? 1 : width) * 4;
    if (row) {
      for (let i = 0; i < row.length; i += 4) {
        const src = start + i * (vertical ? height : 1);
        if (!bytes) {
          for (let c = 0; c < 4; c++) row[i + c] = pixels[src + c];
          continue;
        }
        const a = pixels[src + 3] / 255;
        row[i] = decode[pixels[src]] * a;
        row[i + 1] = decode[pixels[src + 1]] * a;
        row[i + 2] = decode[pixels[src + 2]] * a;
        row[i + 3] = a;
      }
    }
    const source = row || pixels;
    for (let x = 0; x < target; x++) {
      if (!filters[x]) continue;
      const { first, weights, low, high, coverage } = filters[x];
      const dest = (axis === "horizontal" ? y * target + x : x * height + y) * 4;
      for (let channel = 3; channel >= 0; channel--) {
        const offset = (row ? 0 : start) + channel;
        let value = 0;
        for (let i = 0; i < weights.length; i++) {
          value += source[offset + (first + i) * 4] * weights[i];
        }
        if (method !== detail) {
          // Keep premultiplied colors inside the filtered alpha between passes.
          const limit = channel === 3 ? coverage : result[dest + 3];
          result[dest + channel] = Math.max(0, Math.min(limit, value));
          continue;
        }
        let min = source[offset + low * 4], max = min;
        for (let i = low + 1; i <= high; i++) {
          const sample = source[offset + i * 4];
          min = Math.min(min, sample);
          max = Math.max(max, sample);
        }
        result[dest + channel] = Math.max(min * coverage, Math.min(max * coverage, value));
      }
    }
  }
  return result;
}

function resample({ data, width, height }, w, h, method, spanX = w, spanY = h) {
  const x = kernels(width, w, spanX, method);
  const y = width === height && w === h && spanX === spanY ? x : kernels(height, h, spanY, method);
  if (method === detail) {
    // Transpose twice to keep both passes contiguous.
    const rows = pass(data, width, height, x, method);
    return pass(rows, height, w, y, method);
  }
  // Clipping between passes makes order observable at high-contrast edges.
  // The smooth reference processes columns first.
  const columns = pass(data, height, width, y, method, "vertical");
  return pass(columns, width, h, x, method, "horizontal");
}

function icon(source, size, scaledWidth, scaledHeight, method) {
  if (source.width === size && source.height === size && scaledWidth === size && scaledHeight === size) return source;
  const pixels = resample(source, size, size, method, scaledWidth, scaledHeight);
  const image = new ImageData(size, size);
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (a < 0.5 / 255) continue;
    image.data[i] = method.encode(pixels[i] / a);
    image.data[i + 1] = method.encode(pixels[i + 1] / a);
    image.data[i + 2] = method.encode(pixels[i + 2] / a);
    image.data[i + 3] = a * 255;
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

function hasTransparency({ data }) {
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

function rasterIcons(image, sizes, extent, smooth, alpha) {
  let method = detail;
  if (smooth) method = alpha || hasTransparency(image) ? smoothAlpha : smoothOpaque;
  // Share a floating-point master for large photos. Never rescale an
  // already quantized icon to make the next smaller one.
  const scale = 4 * Math.max(...sizes) / Math.max(image.width, image.height);
  let source = image;
  if (scale < 1) {
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    source = { width, height, data: resample(image, width, height, method) };
  }
  return sizes.map(size => icon(source, size, size * image.width / extent, size * image.height / extent,
    smooth && size > extent ? smoothAlpha : method));
}

self.onmessage = ({ data: { image, samples, sizes, extent, smooth, alpha } }) => {
  const icons = samples
    ? samples.map((sample, i) => {
        const size = sizes[i];
        return smooth ? icon(sample, size, size, size, smoothAlpha) : resolveSvg(sample, size);
      })
    : rasterIcons(image, sizes, extent, smooth, alpha);
  self.postMessage(icons, icons.map(frame => frame.data.buffer));
};
