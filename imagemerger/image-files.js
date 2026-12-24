export function loadImageElement(image) {
  return new Promise((resolve, reject) => {
    const element = new Image();
    element.decoding = "async";
    element.addEventListener("load", () => resolve(element), { once: true });
    element.addEventListener("error", () => reject(new Error("Image could not be decoded")), { once: true });
    element.src = image.url;
  });
}

async function decodeFile(file) {
  if (!file.type.startsWith("image/")) return null;
  const url = URL.createObjectURL(file);
  try {
    const element = await loadImageElement({ url });
    if (!element.naturalWidth || !element.naturalHeight) throw new Error("Image has no dimensions");
    const image = {
      file,
      url,
      width: element.naturalWidth,
      height: element.naturalHeight,
      name: file.name,
    };
    return image;
  } catch (error) {
    URL.revokeObjectURL(url);
    console.error(`Could not open ${file.name}`, error);
    return null;
  }
}

export function getImageFiles(fileList) {
  return Array.from(fileList).filter((file) => file.type.startsWith("image/"));
}

export async function decodeFiles(files, signal) {
  const decoded = [];
  for (const file of files) {
    if (signal.aborted) break;
    const image = await decodeFile(file);
    if (image) decoded.push(image);
  }
  return decoded;
}
