const svgType = "image/svg+xml";
const svgNamespace = "http://www.w3.org/2000/svg";

export function isSvg(file) {
  return file.type.split(";")[0] === svgType;
}

function decodeSvgText(text) {
  const prefix = /^data:image\/svg\+xml(?:;[^,]*)?,/i.exec(text);
  if (!prefix) return text;
  try {
    const content = decodeURIComponent(text.slice(prefix[0].length));
    if (!/;base64,$/i.test(prefix[0])) return content.trim();
    const bytes = Uint8Array.from(atob(content), char => char.charCodeAt(0));
    return new TextDecoder().decode(bytes).trim();
  } catch {
    return "";
  }
}

// Design tools often offer both a vector and a PNG on the clipboard.
export function pastedImage(data) {
  const file = Array.from(data.files).find(isSvg);
  if (file) return file;

  let text = decodeSvgText((data.getData(svgType) || data.getData("text/plain")).trim());
  // Ignore incidental icons in copied web pages.
  if (!/^(?:<\?xml\b|<!DOCTYPE\s+svg\b|<!--|<svg[\s/>])/.test(text) || !/<svg[\s/>]/.test(text)) {
    const html = data.getData("text/html");
    const fragment = html.match(/<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/i)?.[1] ?? html;
    text = fragment.trim();
    if (!/^<svg[\s/>]/.test(text)) return null;
  }
  return new File([text], "pasted.svg", { type: svgType });
}

export async function prepareImage(file) {
  if (!isSvg(file)) return file;
  // Keep pasted markup out of the page. Only the image decoder renders it.
  const markup = (await file.text()).trim();
  const doc = new DOMParser().parseFromString(markup, svgType);
  const svg = doc.documentElement;
  if (svg.localName !== "svg" || (svg.namespaceURI && svg.namespaceURI !== svgNamespace) ||
      doc.querySelector("parsererror")) {
    throw new Error("Invalid SVG");
  }
  if (!svg.namespaceURI) svg.setAttribute("xmlns", svgNamespace);

  // A viewBox alone otherwise gets a browser-dependent, rounded layout size.
  const viewBox = svg.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  const relative = name => !svg.hasAttribute(name) || /^(auto|100%)$/.test(svg.getAttribute(name));
  if (viewBox?.length === 4 && viewBox[2] > 0 && viewBox[3] > 0 &&
      relative("width") && relative("height")) {
    svg.setAttribute("width", viewBox[2]);
    svg.setAttribute("height", viewBox[3]);
  }
  return new Blob([new XMLSerializer().serializeToString(svg)], { type: svgType });
}

// Rasterize each grid directly from the vector. Fractional offsets keep
// rectangular artwork centered even when the padding is an odd pixel.
export function sampleSvg(img, sizes, cover) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const { naturalWidth: w, naturalHeight: h } = img;
  const extent = cover ? Math.min(w, h) : Math.max(w, h);
  // The two largest icons share the same 1024px sampling grid.
  const grids = new Map();
  const samples = sizes.map(size => {
    const side = Math.min(size * 8, 1024);
    if (grids.has(side)) return grids.get(side);
    canvas.width = canvas.height = side;
    const scale = side / extent;
    ctx.drawImage(img, (side - w * scale) / 2, (side - h * scale) / 2, w * scale, h * scale);
    const image = ctx.getImageData(0, 0, side, side);
    grids.set(side, image);
    return image;
  });
  canvas.width = 0;
  return samples;
}
