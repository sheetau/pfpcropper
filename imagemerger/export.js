import { canvasToImageBlob } from "../shared/image-export.js";
import { loadImageElement } from "./image-files.js";
import { buildLayout } from "./layout.js";

const MAX_CANVAS_DIMENSION = 16384;
const MAX_CANVAS_AREA = 67_108_864;

function getOutputScale(width, height) {
  return Math.min(
    1,
    MAX_CANVAS_DIMENSION / width,
    MAX_CANVAS_DIMENSION / height,
    Math.sqrt(MAX_CANVAS_AREA / (width * height)),
  );
}

export async function createMergedExport(state) {
  const outputLayout = buildLayout(state, { allImages: true });
  const outputScale = getOutputScale(outputLayout.width, outputLayout.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(outputLayout.width * outputScale));
  canvas.height = Math.max(1, Math.round(outputLayout.height * outputScale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";

  for (const item of outputLayout.items) {
    // A later edit can retire the preview URL while this export is still running.
    const url = URL.createObjectURL(item.image.file);
    try {
      const source = await loadImageElement({ url });
      context.drawImage(
        source,
        item.x * outputScale,
        item.y * outputScale,
        item.width * outputScale,
        item.height * outputScale,
      );
      source.removeAttribute("src");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const blob = await canvasToImageBlob(canvas);
  return { blob, canvas, outputScale };
}
