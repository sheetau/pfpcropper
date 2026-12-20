// A 32-bit icon DIB stores bottom-up BGRA rows followed by a 1-bit AND
// mask. The header height counts both planes, each row is DWORD aligned.
export function encodeDib({ width: size, data }) {
  const headerSize = 40;
  const maskStride = Math.ceil(size / 32) * 4;
  const maskStart = headerSize + size * size * 4;
  const bytes = new Uint8Array(maskStart + size * maskStride);
  const header = new DataView(bytes.buffer);
  header.setUint32(0, headerSize, true);
  header.setInt32(4, size, true);
  header.setInt32(8, size * 2, true);
  header.setUint16(12, 1, true);
  header.setUint16(14, 32, true);
  header.setUint32(20, size * size * 4, true);

  let dest = headerSize;
  for (let y = 0; y < size; y++) {
    let src = (size - 1 - y) * size * 4;
    for (let x = 0; x < size; x++, src += 4, dest += 4) {
      if (!data[src + 3]) {
        bytes[maskStart + y * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
        continue;
      }
      bytes[dest] = data[src + 2];
      bytes[dest + 1] = data[src + 1];
      bytes[dest + 2] = data[src];
      bytes[dest + 3] = data[src + 3];
    }
  }
  return new Blob([bytes]);
}

export function createIco(frames) {
  const directory = new ArrayBuffer(6 + frames.length * 16);
  const view = new DataView(directory);
  view.setUint16(2, 1, true);
  view.setUint16(4, frames.length, true);
  let offset = directory.byteLength;
  frames.forEach(({ size, blob }, index) => {
    const entry = 6 + index * 16;
    const dimension = size === 256 ? 0 : size;
    view.setUint8(entry, dimension);
    view.setUint8(entry + 1, dimension);
    view.setUint16(entry + 4, 1, true);
    view.setUint16(entry + 6, 32, true);
    view.setUint32(entry + 8, blob.size, true);
    view.setUint32(entry + 12, offset, true);
    offset += blob.size;
  });
  return new Blob([directory, ...frames.map(frame => frame.blob)], { type: "image/x-icon" });
}
