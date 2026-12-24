import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";

// The demo's clear-glass shader and material are newer than npm 0.1.0.
const repo = "https://github.com/unzoid/liquid-glass";
const revision = "918891dfcb25c3188a89564fd5b4bd54a060b05f";
const cwd = await mkdtemp(join(tmpdir(), "merger-glass-"));
const git = (...args) => execFileSync("git", args, { cwd, stdio: "inherit" });

// Clear has no per-scene frost/dim controls. Use the same optical profile
// for every control and panel, retaining the upstream bevel and refraction.
async function setClearMaterial(root) {
  const path = join(root, "src/core/material.ts");
  const source = await readFile(path, "utf8");
  const start = source.indexOf('if (kind === "clear")');
  const end = source.indexOf("};", start);
  const clear = source.slice(start, end);
  const frost = "frost: options.floating ? CLEAR_PANEL_FROST : 0,";
  if (!clear.includes(frost) || !clear.includes("dim: 0,")) throw new Error("Review the clear material");
  const fixed = clear.replace(frost, "frost: 1,").replace("dim: 0,", "dim: 0.46,");
  await writeFile(path, source.slice(0, start) + fixed + source.slice(end));
}

// When the three refracted rays straddle a black margin, a white image can
// turn the rim pure cyan or yellow. Keep the centre ray's displacement and
// fade out only the channel split near that edge, reusing the same three taps.
async function limitEdgeDispersion(root) {
  const path = join(root, "src/render/shaders/glass.frag.glsl");
  const shader = await readFile(path, "utf8");
  const start = shader.indexOf("    if (uFrosted == 1) {", shader.indexOf("blue = at + shift"));
  const end = shader.indexOf("\n  }\n  if (uFrosted", start);
  if (start < 0 || end < 0) throw new Error("Review the glass rim shader");
  const sample = `    vec3 r = behindAt(red), g = behindAt(green), b = behindAt(blue);
    vec3 peak = max(max(vec3(r.r, g.r, b.r), vec3(r.g, g.g, b.g)), vec3(r.b, g.b, b.b));
    float low = min(peak.x, min(peak.y, peak.z));
    float high = max(peak.x, max(peak.y, peak.z));
    float edge = (1.0 - smoothstep(0.02, 0.18, low)) * smoothstep(0.03, 0.22, high - low);
    seen = mix(vec3(r.r, g.g, b.b), g, edge);`;
  await writeFile(path, shader.slice(0, start) + sample + shader.slice(end));
}

async function patchRenderer(root) {
  const render = join(root, "src/render");
  const rim = await readFile(new URL("./glass-rim.glsl", import.meta.url), "utf8");

  async function patch(file, replacements) {
    const path = join(render, file);
    let source = await readFile(path, "utf8");
    for (const [pattern, replacement] of replacements) {
      const next = source.replace(pattern, () => replacement);
      if (next === source) throw new Error(`Review the glass renderer patch for ${file}`);
      source = next;
    }
    await writeFile(path, source);
  }

  // Let stepHover fade the existing highlight as the selection lens moves.
  await patch("../motion/lens.ts", [["      springSet(hover.alpha, 0);\n", ""]]);

  // Keep small logo canvases at the same resolution as the glyphs. The
  // usual media path downsamples to screen size before the lens samples it.
  await patch("../capture/walk.ts", [
    ["const size = bitmapSize(natural, place.object, this.dpr, false);\n    const live =",
      "const size = bitmapSize(natural, place.object, this.labelDpr(el, base.owner), false);\n    const live ="],
    // A new layout invalidates all three label bitmaps. Upload these small
    // canvases in the same frame as the text instead of leaving empty slots
    // until createImageBitmap resolves. Other media keeps the async path.
    ["const resource = this.store.putAsync(`still|${key}|${version}`, () =>",
      `const snapshot = el.glassSnapshot?.(size.width, size.height);
    const resource = snapshot
      ? this.store.putSync(\`still|\${key}|\${version}\`, snapshot)
      : this.store.putAsync(\`still|\${key}|\${version}\`, () =>`],
  ]);

  // Use the regional blur cache for incident light. Controls on the same
  // backdrop share the field independently of the refracted image.
  await patch("frost.ts", [
    ["export interface Frost {", "export interface Frost {\n  readonly rimLight?: Frost;"],
  ]);
  await patch("renderer.ts", [
    ["        frosts.set(id, frost);", `        const rimLight = gpu.frost.ensure(
          level.key,
          { target, signature: level.signature, valid: level.layer.valid },
          RIM_SIGMA,
          1,
          frostNeed.get(id) ?? [plan.read],
          viewport,
        );
        frost = { ...frost, rimLight };
        frosts.set(id, frost);`],
    ["frostReach: frostReach(sigma),", "frostReach: frostReach(Math.max(sigma, RIM_SIGMA)),"],
    ['import { FrostCache, frostReach, type Frost } from "./frost";',
      'import { FrostCache, frostReach, type Frost } from "./frost";\nconst RIM_SIGMA = 14;'],
  ]);
  await patch("glass.ts", [
    // Reserve 20px for the sampling ring plus the blur kernel instead of the
    // original 60px radial ray. Preserve the extra room for large lenses.
    ["const margin = backdropMargin(shape);", `const margin = shape.role === "body"
      ? 4 + Math.max(REFLECTION_REACH / 3, 0.25 * Math.min(r.width, r.height))
      : backdropMargin(shape);`],
    ['  "uLocalToFrost",', '  "uLocalToFrost",\n  "uLocalToRimLight",\n  "uRimLight",'],
    ["const UNIT_BAR = 3;", "const UNIT_BAR = 3;\nconst UNIT_RIM_LIGHT = 4;"],
    ["    if (u.uFrost) gl.uniform1i", `    if (u.uRimLight) gl.uniform1i(u.uRimLight, UNIT_RIM_LIGHT);
    if (u.uFrost) gl.uniform1i`],
    ["    if (d.frost && u.uLocalToFrost) {", `    if (u.uRimLight) {
      const light = d.frost?.rimLight;
      const [fx, fy] = light?.uvScale ?? [0, 0];
      state.uniform4f(u.uLocalToRimLight, sx * fx, sy * fy, ox * fx, oy * fy);
      state.texture(UNIT_RIM_LIGHT, light?.texture ?? this.empty);
    }
    if (d.frost && u.uLocalToFrost) {`],
  ]);
  await patch("shaders/glass.frag.glsl", [
    // The title keeps its labels in one texture. Light them with the moving
    // hover pill (lensHover.ink = 0.48) without capturing new text each frame.
    ["if (i == uPillEnd - 1) selected = mask;", `if (i == uPillEnd - 1) selected = max(selected, mask);
    else selected = max(selected, mask * smoothstep(0.0, 0.48, uShape[i].z));`],
    [/\/\/ Gather incident color[\s\S]*?(?=vec3 bodyColor\()/, rim + "\n"],
    [/  \/\/ Keep the centre clear[\s\S]*?lit = ambientRim\(.*?\);/,
      "  if (within < SHEEN_DEPTH) lit = ambientRim(lit, p, f);"],
  ]);
}

async function bundle(root, name, banner, exports) {
  const entry = join(root, "src", `${name}.ts`);
  await writeFile(entry, exports);
  const result = await build({
    root,
    configFile: false,
    publicDir: false,
    worker: { format: "es", rolldownOptions: { output: { minify: true } } },
    build: {
      target: "es2023",
      write: false,
      lib: { entry, formats: ["es"] },
      rolldownOptions: {
        output: { codeSplitting: false, minify: true },
      },
    },
  });
  const { output } = Array.isArray(result) ? result[0] : result;
  if (output.length !== 1 || !output[0].isEntry) throw new Error("Expected a single glass bundle");
  const directory = name === "liquid-glass" ? "shared" : "imagemerger";
  await writeFile(`${directory}/${name}.min.js`, banner + output[0].code);
}

try {
  git("init", "--quiet");
  git("fetch", "--depth=1", repo, revision);
  git("-c", "core.autocrlf=false", "checkout", "--quiet", revision, "--", "packages/liquid-glass");
  const root = join(cwd, "packages/liquid-glass");
  const license = await readFile(join(root, "LICENSE"), "utf8");
  const banner = `/*! @moerat/liquid-glass ${repo}/tree/${revision}\n${license.trim()}\n*/\n`;
  await setClearMaterial(root);
  await limitEdgeDispersion(root);
  await patchRenderer(root);

  const slider = `
    export { createSliderMachine } from "./motion/slider";
    export { slider } from "./motion/constants";
  `;
  await bundle(root, "liquid-glass", banner, `${slider}
    export { createGlassScene } from "./scene/scene";
    export {
      createHighlightMachine, createLensMachine, createPressMachine,
      highlightShapes, lensRoom, lensShapes, pressShapes, sameShapes, thumbShapes,
    } from "./motion/index";
  `);
  await bundle(root, "slider-motion", banner, `${slider}
    export { thumbLensRect } from "./motion/thumb";
  `);
} finally {
  await rm(cwd, { recursive: true, force: true });
}
