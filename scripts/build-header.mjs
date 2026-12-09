import { build } from "esbuild";
import { readFile } from "node:fs/promises";

// These hooks target the pinned bot-avatars 0.2.2 renderer and pointer rig.
function replaceHook(source, before, after) {
  if (source.split(before).length !== 2) {
    throw new Error(`Review the bot-avatars integration: missing or ambiguous hook ${before}`);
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

await build({
  entryPoints: ["cropper/header.js"],
  outfile: "cropper/header.min.js",
  bundle: true,
  format: "esm",
  minify: true,
  alias: { "react/jsx-runtime": "preact/jsx-runtime", react: "preact/compat" },
  plugins: [{
    name: "cropper-square",
    setup(builder) {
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
