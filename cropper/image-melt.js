import { listen, onLeave } from "../shared/lifecycle.js";
import { waveRecoil } from "./panel-reveal.js";

const DURATION = 1260;
const HANDOFF = 160;
const MAX_SIDE = 1024;
const FULL_RELEASE = 1 - waveRecoil(1);

function meltProgress(t) {
  // Keep the initial burst and bring the time slope to zero at rest.
  const settled = t + (1 - t) * t ** 4;
  const burst = settled + 0.25 * settled * (1 - settled) ** 4;
  const released = (1 - waveRecoil(burst)) / FULL_RELEASE;
  return settled + 0.78 * (released - settled);
}

const vertex = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const fragment = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 uv;
uniform sampler2D before, after;
uniform sampler3D origin, destination;
uniform float time, cropScale;
out vec4 color;

// Gather neighbouring pigment along and across the path. At rest this
// collapses to one exact full-resolution source pixel.
vec4 pigment(sampler2D photo, vec3 path) {
  vec2 p = uv + path.xy;
  float radius = 0.084 * (1.0 - exp(-11.0 * pow(path.z, 1.37)));
  float lod = log2(max(1.0, radius * float(textureSize(photo, 0).x) * 0.98));
  vec2 along = path.xy * (radius / max(0.001, length(path.xy)));
  vec2 across = vec2(-along.y, along.x) * 0.76;
  vec4 sum = 4.0 * textureLod(photo, p, lod);
  sum += 2.0 * (textureLod(photo, p - along, lod) + textureLod(photo, p + along, lod)
              + textureLod(photo, p - across, lod) + textureLod(photo, p + across, lod));
  sum += textureLod(photo, p + along + across, lod) + textureLod(photo, p + along - across, lod)
       + textureLod(photo, p - along + across, lod) + textureLod(photo, p - along - across, lod);
  return sum / 16.0;
}

// Sample the ink carried on either side of a fold. The interpolated
// coordinate in the middle can point to a completely different region.
vec4 transport(sampler2D photo, sampler3D paths, vec3 pos, vec3 path, float fold) {
  vec4 ink = pigment(photo, path);
  if (fold == 0.0) return ink;
  vec4 sum = vec4(0.0);
  float weight = 0.0;
  vec2 radius = vec2(4.0) / vec2(textureSize(paths, 0).xy);
  float lod = log2(float(textureSize(photo, 0).x) * 0.085);
  for (int i = 0; i < 8; i++) {
    float angle = float(i) * 0.785398;
    vec2 offset = radius * vec2(cos(angle), sin(angle));
    vec3 neighbour = pos + vec3(offset, 0.0);
    float w = 1.01 - textureLod(destination, neighbour, 0.0).w;
    vec2 delta = textureLod(paths, neighbour, 0.0).xy;
    sum += w * textureLod(photo, uv + delta, lod);
    weight += w;
  }
  return mix(ink, sum / weight, fold);
}

void main() {
  vec3 dims = vec3(textureSize(origin, 0));
  vec3 pos = vec3((uv - 0.5) * cropScale + 0.5, (time * (dims.z - 1.0) + 0.5) / dims.z);
  vec4 a = texture(origin, pos);
  vec4 b = texture(destination, pos);
  float concentration = smoothstep(0.0, 0.985, a.w);

  vec4 oldInk = transport(before, origin, pos, a.xyz, b.w * smoothstep(0.12, 0.4, time));
  vec4 newInk = transport(after, destination, pos, b.xyz, b.w * smoothstep(0.12, 0.4, 1.0 - time));
  color = mix(oldInk, newInk, concentration);
}`;

function createRenderer(onLoss) {
  const surface = canvas(1);
  const gl = surface.getContext("webgl2", { antialias: false, depth: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  surface.addEventListener("webglcontextlost", onLoss);

  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn(gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  const time = gl.getUniformLocation(program, "time");

  function texture(unit, name, target) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const handle = gl.createTexture();
    gl.bindTexture(target, handle);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
    return handle;
  }

  function load(before, after, { paths, side, size, steps }) {
    gl.uniform1f(gl.getUniformLocation(program, "cropScale"), side / size);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const maps = paths.map((path, i) => {
      const handle = texture(i, i ? "destination" : "origin", gl.TEXTURE_3D);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, size, size, steps + 1, 0, gl.RGBA, gl.FLOAT, path);
      return handle;
    });
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const width = Math.max(before.width, after.width);
    const height = Math.max(before.height, after.height);
    if (surface.width !== width) surface.width = width;
    if (surface.height !== height) surface.height = height;
    gl.viewport(0, 0, surface.width, surface.height);
    const photos = [before, after].map((image, i) => {
      const handle = texture(i + 2, i ? "after" : "before", gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      return handle;
    });
    return [...maps, ...photos];
  }
  function draw(t) {
    gl.uniform1f(time, t);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  return { surface, load, draw, release: images => images.forEach(image => gl.deleteTexture(image)) };
}

function canvas(width, height = width) {
  const image = document.createElement("canvas");
  image.width = width;
  image.height = height;
  return image;
}

export function setupImageMelt(area, skipEffects, drawCrop, colorPreview) {
  let worker, sample, renderer, pending, current;
  let sequence = 0;

  function finish() {
    pending = null;
    if (!current) return;
    cancelAnimationFrame(current.frame);
    area.classList.remove("is-melting");
    area.style.removeProperty("--melt-handoff");
    current.surface?.remove();
    if (current.images) renderer.release(current.images);
    current = null;
  }

  function capture() {
    const ratio = Math.min(devicePixelRatio, MAX_SIDE / Math.max(area.clientWidth, area.clientHeight));
    const width = Math.max(1, Math.round(area.clientWidth * ratio));
    const height = Math.max(1, Math.round(area.clientHeight * ratio));
    const image = canvas(width, height);
    const ctx = image.getContext("2d");
    if (current) ctx.drawImage(current.surface, 0, 0, width, height);
    else if (colorPreview.hidden) {
      // Match the browser's downsampling of the unfiltered preview.
      ctx.imageSmoothingQuality = "medium";
      drawCrop(ctx, width, height);
    } else ctx.drawImage(colorPreview, 0, 0, width, height);
    return image;
  }

  function prepare() {
    if (skipEffects.matches || renderer === null || pending || !area.clientWidth) return;
    const before = capture();
    finish();
    pending = before;
  }

  function show(surface) {
    surface.className = "image-melt u-absolute u-fill";
    surface.setAttribute("aria-hidden", "true");
    area.append(surface);
    area.classList.add("is-melting");
    current.surface = surface;
  }

  function play(flow) {
    if (!renderer) {
      renderer = createRenderer(() => {
        finish();
        renderer = undefined;
      });
      if (!renderer) return finish();
    }
    const images = renderer.load(current.before, current.after, flow);
    current.surface?.remove();
    current = { images };
    show(renderer.surface);
    const start = performance.now();
    function tick(now) {
      const elapsed = Math.max(0, now - start);
      if (elapsed >= DURATION) return finish();
      renderer.draw(meltProgress(elapsed / DURATION));
      // Cover residual sampling differences at fractional display scales.
      const remaining = DURATION - elapsed;
      if (remaining < HANDOFF) {
        const t = 1 - remaining / HANDOFF;
        area.style.setProperty("--melt-handoff", t * t * (3 - 2 * t));
      }
      current.frame = requestAnimationFrame(tick);
    }
    tick(start);
  }

  // The worker only needs the two visible crops at the flow grid resolution.
  function analyse() {
    const { width } = sample.canvas;
    function pixels(image) {
      sample.drawImage(image, 0, 0, width, width);
      return sample.getImageData(0, 0, width, width).data;
    }
    const before = pixels(current.before);
    const after = pixels(current.after);
    if (before.every((value, i) => value === after[i])) return finish();
    worker.postMessage({ before, after, id: current.id }, [before.buffer, after.buffer]);
  }

  function previewReady() {
    if (skipEffects.matches || renderer === null) return finish();
    if (!worker) {
      try {
        worker = new Worker(new URL("./ink-flow.js", import.meta.url), { type: "module" });
      } catch {
        renderer = null;
        return finish();
      }
      worker.onmessage = ({ data }) => {
        if (!sample) {
          sample = canvas(data.side).getContext("2d", { willReadFrequently: true });
          sample.imageSmoothingQuality = "high";
          sample.globalCompositeOperation = "copy";
          if (current) analyse();
        } else if (data.id === current?.id) {
          play(data);
        }
      };
      worker.onerror = () => {
        worker.terminate();
        worker = null;
        renderer = null;
        finish();
      };
    }
    if (!pending) return finish();
    current = { before: pending, after: capture(), id: ++sequence };
    pending = null;
    show(current.before);
    if (sample) analyse();
  }

  listen(skipEffects, "change", finish);
  onLeave(() => {
    finish();
    worker?.terminate();
    renderer?.surface.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
  });
  return { prepare, previewReady, finish };
}
