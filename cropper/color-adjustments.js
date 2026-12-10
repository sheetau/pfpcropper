// Bradford chromatic adaptation, expressed in linear sRGB: RGB → XYZ → cone
// responses, scale by destination/source white, then transform back to RGB.
// Endpoints use CIE daylight whites D50 and D75 relative to the sRGB D65 white.
const D65_TO_D50 = [
  1.064170708, 0.097532514, 0.014447935,
  -0.004675676, 0.975659852, 0.004717733,
  -0.006404832, -0.022185817, 0.750453391,
];
const D65_TO_D75 = [
  0.973489970, -0.037380044, -0.006965363,
  0.001768282, 1.007254818, -0.002604838,
  0.003247795, 0.011759565, 1.130111813,
];
const luminance = [0.212639, 0.715169, 0.072192];
const decode = Float32Array.from({ length: 256 }, (_, i) => {
  const s = i / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});
const steps = 16384;
const encode = Uint8ClampedArray.from({ length: steps + 1 }, (_, i) => {
  const v = i / steps;
  return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
});

function lookupIndex(value) {
  if (value < 0.5) return 0;
  if (value >= steps - 0.5) return steps;
  // Inside these bounds the rounded index fits in a signed 32-bit integer.
  return (value + 0.5) | 0;
}

let lastContrast;
let toneCurve;
function getToneCurve(contrast) {
  if (!contrast) return null;
  if (contrast === lastContrast) return toneCurve;
  // An S-curve in luminance: anchor black, 18% middle gray and white.
  // Store the luminance gain so the curve can preserve channel ratios.
  const pivotOdds = 0.18 / (1 - 0.18);
  const slope = 2 ** (contrast / 100);
  toneCurve = Float32Array.from({ length: steps + 1 }, (_, i) => {
    if (i === steps) return 1;
    const y = Math.max(1, i) / steps;
    const odds = pivotOdds * (y / ((1 - y) * pivotOdds)) ** slope;
    return odds / ((1 + odds) * y);
  });
  lastContrast = contrast;
  return toneCurve;
}

export function createColorTransform({ brightness, contrast, saturation, warmth }) {
  if (!(brightness || contrast || saturation || warmth)) return null;
  const exposure = 2 ** (brightness / 50);
  if (!(contrast || saturation || warmth)) {
    const channel = Uint8Array.from(decode, linear => encode[lookupIndex(exposure * linear * steps)]);
    return (source, output = source) => {
      for (let i = 0; i < source.length; i += 4) {
        output[i] = channel[source[i]];
        output[i + 1] = channel[source[i + 1]];
        output[i + 2] = channel[source[i + 2]];
        output[i + 3] = source[i + 3];
      }
    };
  }

  const white = warmth > 0 ? D65_TO_D50 : D65_TO_D75;
  const amount = Math.abs(warmth) / 100;
  const chroma = 1 + saturation / 100;
  const curve = getToneCurve(contrast);

  // Combine white balance, exposure and luminance-preserving saturation
  // before visiting pixels. Only the final sRGB encoding clips out-of-gamut RGB.
  const matrix = white.map((v, i) => (i % 4 === 0 ? 1 - amount : 0) + amount * v);
  for (let col = 0; col < 3; col++) {
    const gray = luminance.reduce((sum, w, row) => sum + w * matrix[3 * row + col], 0);
    for (let row = 0; row < 3; row++) {
      const i = 3 * row + col;
      matrix[i] = exposure * (gray + chroma * (matrix[i] - gray));
    }
  }
  const [rr, rg, rb, gr, gg, gb, br, bg, bb] = matrix;
  return (source, output = source) => {
    for (let i = 0; i < source.length; i += 4) {
      const r = decode[source[i]], g = decode[source[i + 1]], b = decode[source[i + 2]];
      const red = rr * r + rg * g + rb * b;
      const green = gr * r + gg * g + gb * b;
      const blue = br * r + bg * g + bb * b;
      let scale = steps;
      if (curve) {
        const y = red * luminance[0] + green * luminance[1] + blue * luminance[2];
        scale *= curve[lookupIndex(y * steps)];
      }
      output[i] = encode[lookupIndex(red * scale)];
      output[i + 1] = encode[lookupIndex(green * scale)];
      output[i + 2] = encode[lookupIndex(blue * scale)];
      output[i + 3] = source[i + 3];
    }
  };
}
