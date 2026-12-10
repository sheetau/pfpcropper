const svgNS = "http://www.w3.org/2000/svg";
// The texture covers the right half of a circle out to 1.5 radii. RG holds
// signed radial displacement about (128, 128): outward at the crest, inward
// immediately behind it. B is the reveal and the upper half of A is the blur.
const fieldImage = new Image();
fieldImage.src = new URL("../assets/effects/panel-wave.png", import.meta.url).href;
// The default black wave only needs the displacement texture. Opt into the
// light and chromatic layers with ?wave=original.
const original = new URLSearchParams(location.search).get("wave") === "original"
  ? await import("./panel-wave-original.js")
  : null;
const travelDuration = 620;
const waveDuration = 960;
const tailDuration = 640;
const fieldExtent = 1.5;

function smoothStep(value) {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

// Rewriting an SVG attribute can invalidate its filter even if the value is
// unchanged. Several animation parameters plateau at different times.
function whenChanged(update, previous) {
  return value => {
    if (value === previous) return;
    update(value);
    previous = value;
  };
}

// Evaluate cubic-bezier(.22, 1, .36, 1) for the radius, independently of energy.
function travel(time) {
  let low = 0, high = 1;
  for (let i = 0; i < 14; i++) {
    const u = (low + high) / 2;
    const v = 1 - u;
    if (u * (3 * .22 * v * v + 3 * .36 * v * u + u * u) < time) low = u;
    else high = u;
  }
  return 1 - (1 - (low + high) / 2) ** 3;
}

// Each live DOM layer samples the same curved wave in panel coordinates.
// The padded filter region lets the displaced and blurred pixels spill out
// naturally at the edges of the panel.
function makeLens(definitions, element, box, wave, incoming) {
  const bend = Math.min(26, wave.width * .085);
  const blur = bend * .23;
  const spectrumScale = bend * 255 / 82;
  const pad = Math.ceil((original ? spectrumScale / 2 : bend) + 4 * blur);
  const xBias = .5 + 128 / 255;
  const yBias = .5 + 128 / 255 / wave.aspect;
  const filter = document.createElementNS(svgNS, "filter");
  filter.id = `panel-wave-${definitions.childElementCount}`;
  filter.setAttribute("color-interpolation-filters", "sRGB");
  filter.setAttribute("x", -pad / box.width);
  filter.setAttribute("y", -pad / box.height);
  filter.setAttribute("width", 1 + 2 * pad / box.width);
  filter.setAttribute("height", 1 + 2 * pad / box.height);
  // Fade the blurred crest into the page's black background in the same
  // composite that blends it with the sharp content.
  const crestOpacity = original ? 1 : .4;
  filter.innerHTML = `
    <feImage href="${fieldImage.src}" preserveAspectRatio="none" result="ring"/>
    <feColorMatrix in="ring" values="1 0 0 0 0   0 1 0 0 0   0 0 1 0 0   0 0 0 0 1" result="channels"/>
    <feFlood flood-color="#808000" result="neutral"/>
    <feComposite in="channels" in2="neutral" operator="over" result="field"/>
    <feColorMatrix in="field" values="-1 0 0 0 ${xBias}   0 ${-1 / wave.aspect} 0 0 ${yBias}   0 0 0 0 0   0 0 0 0 1" result="offset"/>
    <feDisplacementMap in="SourceGraphic" in2="offset" scale="${bend * 2}"
                       xChannelSelector="R" yChannelSelector="G" result="displaced"/>
    <feComposite in="displaced" in2="SourceGraphic" operator="arithmetic" k2="1" k3="0" result="bent"/>
    ${original ? original.spectrumNodes(spectrumScale, wave.aspect, xBias, yBias) : ""}
    <feGaussianBlur in="${original ? "spectrum" : "displaced"}" stdDeviation="${blur}" result="soft"/>
    <feColorMatrix in="ring" values="0 0 0 0 0   0 0 0 0 0   0 0 0 0 0   0 0 0 2 -1" result="crest"/>
    <feComposite in="soft" in2="crest" operator="in" result="atCrest"/>
    <feComposite in="displaced" in2="crest" operator="out" result="away"/>
    <feComposite in="atCrest" in2="away" operator="arithmetic" k2="${crestOpacity}" k3="1" result="content"/>
    <feColorMatrix in="field" values="0 0 0 0 0   0 0 0 0 0   0 0 0 0 0   0 0 ${incoming ? "1 0 0" : "-1 0 1"}" result="coverage"/>
    <feComposite in="content" in2="coverage" operator="in"/>`;
  const fields = filter.querySelectorAll("feImage");
  const [bendMap, ...spectralMaps] = filter.querySelectorAll("feDisplacementMap");
  const positionMix = filter.querySelector('[result="bent"]');
  const bendConsumers = filter.querySelectorAll('[in="displaced"]:not([result="bent"])');
  const soft = filter.querySelector("feGaussianBlur");
  const crest = filter.querySelector('[result="crest"]');
  for (const field of fields) field.setAttribute("x", wave.x - box.left);
  definitions.append(filter);
  element.classList.add("panel-wave-layer");
  element.style.filter = `url(#${filter.id})`;
  function resize(rx, ry) {
    for (const field of fields) {
      field.setAttribute("width", fieldExtent * rx);
      field.setAttribute("height", 2 * fieldExtent * ry);
      field.setAttribute("y", wave.y - box.top - fieldExtent * ry);
    }
  }
  const setBend = whenChanged(sample => bendMap.setAttribute("scale", bend * 2 * sample));
  const setSource = whenChanged(source => {
    for (const node of bendConsumers) node.setAttribute("in", source);
  }, "displaced");
  const mixPosition = whenChanged(weight => {
    if (weight === 0 || weight === 1) {
      setSource(weight === 0 ? "SourceGraphic" : "displaced");
    } else {
      positionMix.setAttribute("k2", weight);
      positionMix.setAttribute("k3", 1 - weight);
      setSource("bent");
    }
  }, 1);
  const setOpticalSample = whenChanged(sample => {
    for (const map of spectralMaps) map.setAttribute("scale", spectrumScale * sample);
    soft.setAttribute("stdDeviation", blur * sample);
  });
  const setCrest = whenChanged(energy => {
    crest.setAttribute("values", `0 0 0 0 0   0 0 0 0 0   0 0 0 0 0   0 0 0 ${energy * 255 / 127} ${-energy * 128 / 127}`);
  });
  function paint(energy, opticalEnergy, settling) {
    // At the right edge the remaining recoil is only a few pixels. Interpolate
    // the sampled colors to their resting positions instead of rounding ever
    // smaller displacement coordinates. The optical trail fades over them.
    const sampleEnergy = settling ? Math.max(.25, energy) : energy;
    setBend(sampleEnergy);
    if (settling) mixPosition(energy / sampleEnergy);
    setOpticalSample(settling ? Math.max(.22, opticalEnergy) : opticalEnergy);
    setCrest(opticalEnergy);
  }
  return { resize, paint };
}

export function setupPanelReveal(cropper, reducedMotion) {
  const container = cropper.parentElement;
  const guide = container.querySelector(".empty-guide");
  const editor = container.querySelector(".side");
  let cleanup;

  function finish() {
    cleanup?.();
    cleanup = undefined;
  }

  function show() {
    finish();
    if (reducedMotion.matches || cropper.classList.contains("has-image")) {
      cropper.classList.add("has-image");
      return;
    }
    const before = guide.getBoundingClientRect();
    const previewTop = cropper.getBoundingClientRect().top;
    guide.style.width = `${before.width}px`;
    guide.style.height = `${before.height}px`;
    guide.classList.add("is-leaving");
    guide.inert = true;
    cropper.classList.add("has-image");

    // On narrow screens the info row moves above the preview. Use the real
    // grid slots so editing remains available as the preview settles into place.
    const stacked = getComputedStyle(editor).display === "contents";
    const incoming = stacked ? [...editor.children] : [editor];
    const layers = [guide, ...incoming];
    const rects = layers.map(layer => layer.getBoundingClientRect());
    const top = Math.min(...rects.map(rect => rect.top));
    const bottom = Math.max(...rects.map(rect => rect.bottom));
    const { left, width } = rects[0];
    const wave = {
      x: left - width * .44, y: (top + bottom) / 2, width,
      aspect: .75 * (bottom - top) / width,
    };
    const animations = [];
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("panel-wave-defs");
    let raf;
    const follow = (node, distance) => {
      if (Math.abs(distance) > .5) animations.push(node.animate(
        [{ translate: `0 ${distance}px` }, { translate: "0 0" }],
        { duration: travelDuration, easing: "ease-out" },
      ));
    };
    const useLens = fieldImage.complete && fieldImage.naturalWidth
      && (!original || (original.spectrumImage.complete && original.spectrumImage.naturalWidth))
      && rects.every(box => box.width && box.height);
    if (useLens) container.append(svg);
    const lenses = useLens ? layers.map((layer, i) => makeLens(svg, layer, rects[i], wave, layer !== guide)) : [];
    const lights = useLens && original
      ? original.makeWaveLights(container, wave, rects, top, bottom, stacked)
      : [];
    if (!useLens) {
      for (const layer of layers) animations.push(layer.animate(
        { opacity: layer === guide ? [1, 0] : [0, 1] }, { duration: travelDuration, fill: "both" },
      ));
    }
    if (stacked) {
      const shift = previewTop - cropper.getBoundingClientRect().top;
      for (const layer of container.querySelectorAll("#cropper, #cropper-border, #placeholder, #crop-guides, .crop-backdrop-origin")) {
        follow(layer, shift);
      }
      follow(guide, before.top - rects[0].top);
    }
    cleanup = () => {
      cancelAnimationFrame(raf);
      for (const animation of animations) {
        animation.onfinish = null;
        animation.cancel();
      }
      for (const light of lights) light.remove();
      for (const layer of layers) {
        layer.style.removeProperty("filter");
        layer.classList.remove("panel-wave-layer");
      }
      guide.classList.remove("is-leaving");
      guide.style.removeProperty("width");
      guide.style.removeProperty("height");
      guide.inert = false;
      svg.remove();
      window.removeEventListener("resize", finish);
      reducedMotion.removeEventListener("change", finish);
    };
    window.addEventListener("resize", finish);
    reducedMotion.addEventListener("change", finish);
    if (!useLens) {
      animations[0].onfinish = finish;
      return;
    }
    const moveWave = whenChanged(t => {
      const rx = width * (.19 + 1.94 * travel(.55 * t));
      const ry = rx * wave.aspect;
      for (const lens of lenses) lens.resize(rx, ry);
      for (const light of lights) {
        light.style.setProperty("--wave-rx", `${rx}px`);
        light.style.setProperty("--wave-ry", `${ry}px`);
      }
    });
    const start = performance.now();
    function tick(now) {
      const elapsed = Math.max(0, now - start);
      if (elapsed >= waveDuration + tailDuration) return finish();
      const t = Math.min(elapsed / waveDuration, 1);
      // The radius stops at its original endpoint. The recoil in the field
      // then sits at the right edge and can decay independently of the crest.
      const sinceRelease = Math.max(0, elapsed / waveDuration - .40);
      const fast = sinceRelease * 13;
      const slow = sinceRelease * 3;
      const tail = (elapsed - waveDuration) / tailDuration;
      const tailFade = 1 - smoothStep(tail);
      const recoil = .58 * (1 + fast) * Math.exp(-fast)
        + .42 * (1 + slow) * Math.exp(-slow) * tailFade;
      const settle = smoothStep(tail / .60);
      const launch = smoothStep(t / .09);
      const energy = launch * recoil * (1 - settle);
      // Optical strength affects both the sampled image and its blend weight.
      // Split the release between them so the faint trail survives both stages.
      const opticalEnergy = launch * Math.sqrt(recoil);
      // Once the lens has settled, only the original variant has glow left.
      const lensEnergy = opticalEnergy * (1 - smoothStep((tail - .60) / .25));
      if (t === 1 && guide.classList.contains("is-leaving")) {
        guide.classList.remove("is-leaving");
        lenses.shift(); // Only the incoming layers are visible during the tail.
      }
      if (tail >= .85 && !lights.length) return finish();
      if (tail >= .85 && lenses.length) {
        for (const layer of incoming) {
          layer.style.removeProperty("filter");
          layer.classList.remove("panel-wave-layer");
        }
        lenses.length = 0;
      }
      moveWave(t);
      for (const lens of lenses) lens.paint(energy, lensEnergy, sinceRelease > 0);
      for (const light of lights) {
        light.style.opacity = opticalEnergy * (1 - smoothStep((tail - .85) / .15));
      }
      raf = requestAnimationFrame(tick);
    }
    tick(start);
  }
  return { show, finish };
}
