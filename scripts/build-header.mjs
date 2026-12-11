import { build } from "esbuild";
import { readFile } from "node:fs/promises";

// Build-time hooks for the pinned bot-avatars and metal-fx renderers.
function replaceHook(source, before, after) {
  if (source.split(before).length !== 2) {
    throw new Error(`Review the header integration: missing or ambiguous hook ${before}`);
  }
  return source.replace(before, after);
}

const paintPill = `function paintPill(ctx, ink, openness) {
  const radius = 5;
  const stem = 10 * openness;
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.roundRect(-radius, -radius - stem / 2, radius * 2, radius * 2 + stem, radius);
  ctx.fill();
}`;

// Tinting the projected body only needs its alpha. Keep the renderer's
// original mask and edge rasterization while skipping its lighting tables.
function useUnlitMask(source) {
  source = replaceHook(source,
    'const c = k1(t, (n.typeKey ?? Me(n.path)) + (l ? "|fabric" : "")), f = x1(o), b = (() => {',
    `const unlit = !l && !e.shadow && !e.highlight && !e.rim;
    const c = k1(t, (n.typeKey ?? Me(n.path)) + (unlit ? "|mask" : l ? "|fabric" : ""), unlit);
    const f = unlit ? null : x1(o), b = unlit ? [0, -1] : (() => {`);
  source = replaceHook(source, "function k1(t, n) {", "function k1(t, n, unlit) {");
  for (const key of ["mc", "mcPrev", "mcMix"]) {
    const allocation = "new Float32Array(_0 * 3)";
    source = replaceHook(source, `${key}: ${allocation}`, `${key}: unlit ? null : ${allocation}`);
  }
  source = replaceHook(source, "if ((Pe(f.L, c.L)", "if (!unlit && (Pe(f.L, c.L)");

  // Compute coverage first so a mask with no RGB table can stop there.
  const coverage = `    const k = d[c] / Sr;
    o[f + 3] = k >= 1 ? 255 : k <= 0 ? 0 : Math.round(255 * k * k * (3 - 2 * k));`;
  const lighting = "    let M = a ? s[a.ao[c]]";
  source = replaceHook(source, coverage, "");
  return replaceHook(source, lighting, `${coverage}\n    if (!n) continue;\n${lighting}`);
}

function optimizeMetal(source) {
  // The glow and cursor sample the same CPU-side texture between WebGL
  // readbacks. Cache by texel and sampling radius for that readback only.
  const read = "e.readPixels(0, 0, o, a, e.RGBA, e.UNSIGNED_BYTE, x.glowPixels);";
  source = replaceHook(source, read, read + "\n  x.glowSamples?.clear();");
  const sample = "function ga(t, e, n, o, a, i) {";
  source = replaceHook(source, sample, sample + `
    const samples = x.glowSamples ??= new Map();
    const key = o + "," + a + "," + i;
    const previous = samples.get(key);
    if (previous) return previous;`);
  source = replaceHook(source, "  return Ct;", "  samples.set(key, { ...Ct });\n  return Ct;");

  // The reflection needs the bounds of pixels with alpha > 8. One such
  // pixel on each edge proves the full rectangle is the exact answer.
  const pixels = "const r = i.getImageData(e, n, o, a).data;";
  return replaceHook(source, pixels, pixels + `
    const midX = o >> 1, midY = a >> 1;
    if (r[midX * 4 + 3] > 8 && r[((a - 1) * o + midX) * 4 + 3] > 8 &&
        r[(midY * o) * 4 + 3] > 8 && r[(midY * o + o - 1) * 4 + 3] > 8) {
      return { x: e, y: n, w: o, h: a };
    }`);
}

await build({
  entryPoints: { header: "cropper/header.js", "header-3d": "cropper/avatar-3d.js" },
  outdir: "cropper",
  entryNames: "[name].min",
  chunkNames: "header-shared.min",
  splitting: true,
  loader: { ".svg": "text" },
  bundle: true,
  format: "esm",
  minify: true,
  alias: { "react/jsx-runtime": "preact/jsx-runtime", react: "preact/compat" },
  plugins: [{
    name: "cropper-header",
    setup(builder) {
      builder.onLoad({ filter: /[\\/]metal-fx[\\/]dist[\\/]index\.es\.js$/ }, async ({ path }) => ({
        contents: optimizeMetal(await readFile(path, "utf8")),
      }));
      builder.onLoad({ filter: /[\\/]bot-avatars[\\/]dist[\\/]index\.es\.js$/ }, async ({ path }) => {
        let source = await readFile(path, "utf8");
        source = replaceHook(source, "t.strokeStyle = r, t.lineWidth = R, t.stroke(ri(E, z, B));", "paintPill(t, r, F);");

        // Supersample the live canvas, its rest pose and its cached plastic surfaces
        // at the same density, keeping layout size and pointer coordinates in CSS pixels.
        const nativeDensity = 'Math.min(2, typeof devicePixelRatio == "number" && devicePixelRatio || 1)';
        if (source.split(nativeDensity).length !== 4) {
          throw new Error("Review bot-avatars pixel density for animation, reduced motion and prewarming.");
        }
        source = source.replaceAll(nativeDensity, "Math.min(4, 2 * (window.devicePixelRatio || 1))");

        source = useUnlitMask(source);

        // Keep the projected plastic silhouette, including its sides. Tint just
        // the body before the renderer clips and projects the eyes onto it.
        source = replaceHook(source, "const Pt = B(s.path, ht, u), Ot =", `const Pt = B(s.path, ht, u);
          t.save();
          t.resetTransform();
          t.globalCompositeOperation = "source-in";
          t.fillStyle = s.color;
          t.fillRect(0, 0, t.canvas.width, t.canvas.height);
          t.restore();
          const Ot =`);

        // Use the stock direction and damped tracking across the viewport.
        // Its existing pointerleave and blur listeners release the gaze.
        source = replaceHook(source, "is < 1 ? 1 : is > Fn ? 0 : 1 - (is - 1) / (Fn - 1)",
          "Number(os.x >= 0 && os.y >= 0 && os.x < innerWidth && os.y < innerHeight)");
        return { contents: paintPill + "\n" + source };
      });
    },
  }],
});
