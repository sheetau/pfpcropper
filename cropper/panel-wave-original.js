// RG and BA store the red and blue sample positions (82 levels per unit).
// Both follow the lens; their separation trails the inside of the crest.
export const spectrumImage = new Image();
spectrumImage.src = new URL("../assets/effects/panel-wave-spectrum.png", import.meta.url).href;

// The black wave omits the two additional samples and all channel compositing.
export function spectrumNodes(scale, aspect, xBias, yBias) {
  return `
    <feImage href="${spectrumImage.src}" preserveAspectRatio="none" result="spectralField"/>
    <feColorMatrix in="spectralField" values="-1 0 0 0 ${xBias}   0 ${-1 / aspect} 0 0 ${yBias}   0 0 0 0 0   0 0 0 0 1" result="outerOffset"/>
    <feDisplacementMap in="SourceGraphic" in2="outerOffset" scale="${scale}"
                       xChannelSelector="R" yChannelSelector="G" result="outer"/>
    <feColorMatrix in="outer" values=".88 0 0 0 0   0 .08 0 0 0   0 0 0 0 0   0 0 0 1 0" result="red"/>
    <feColorMatrix in="displaced" values=".12 0 0 0 0   0 .84 0 0 0   0 0 .12 0 0   0 0 0 1 0" result="green"/>
    <feColorMatrix in="spectralField" values="0 0 -1 0 ${xBias}   0 0 0 ${-1 / aspect} ${yBias}   0 0 0 0 0   0 0 0 0 1" result="innerOffset"/>
    <feDisplacementMap in="SourceGraphic" in2="innerOffset" scale="${scale}"
                       xChannelSelector="R" yChannelSelector="G" result="inner"/>
    <feColorMatrix in="inner" values="0 0 0 0 0   0 .08 0 0 0   0 0 .88 0 0   0 0 0 1 0" result="blue"/>
    <feComposite in="red" in2="green" operator="arithmetic" k2="1" k3="1" result="rg"/>
    <feComposite in="rg" in2="blue" operator="arithmetic" k2="1" k3="1" result="spectrum"/>`;
}

function makeWaveLight(container, parent, box, wave) {
  const pad = Math.min(wave.width * .16, 48);
  const light = document.createElement("div");
  light.className = "panel-wave-light";
  light.setAttribute("aria-hidden", "true");
  Object.assign(light.style, {
    left: `${box.left - parent.left - pad}px`, top: `${box.top - parent.top - pad}px`,
    width: `${box.width + 2 * pad}px`, height: `${box.height + 2 * pad}px`,
  });
  light.style.setProperty("--light-feather", `${pad * 1.6}px`);
  light.style.setProperty("--wave-x", `${wave.x - box.left + pad}px`);
  light.style.setProperty("--wave-y", `${wave.y - box.top + pad}px`);
  container.append(light);
  return light;
}

// The preview separates the info and controls on mobile. Give the two
// visible regions soft edges while sampling the same expanding ring.
export function makeWaveLights(container, wave, rects, top, bottom, stacked) {
  const { left, width } = rects[0];
  const boxes = stacked
    ? [rects[1], new DOMRect(left, rects[2].top, width, bottom - rects[2].top)]
    : [new DOMRect(left, top, width, bottom - top)];
  const parent = container.getBoundingClientRect();
  return boxes.map(box => makeWaveLight(container, parent, box, wave));
}
