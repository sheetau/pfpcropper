const cursors = new Map();
const cornerArrow = "M9 11.5l2.5 2.5 2.5-2.5M2 4.5h7a2.5 2.5 0 0 1 2.5 2.5v7M4.5 2 2 4.5 4.5 7";
const edgeArrow = "M14.67 5.76v4.49h-4.49M5.82 10.24H1.33V5.75M14.67 10.24l-1.95-1.95c-2.6-2.6-6.82-2.6-9.43 0l-1.95 1.95";

// The curved arrow faces up and the bent arrow faces the top right.
export function rotationCursor(radians) {
  const direction = (Math.round(radians * 4 / Math.PI) + 10) % 8;
  if (!cursors.has(direction)) {
    const arrows = direction % 2 ? cornerArrow : edgeArrow;
    const angle = Math.floor(direction / 2) * 90;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="-4 -4 24 24">
      <g transform="rotate(${angle} 8 8)" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="${arrows}" stroke="black" stroke-width="3.5"/>
        <path d="${arrows}" stroke="white" stroke-width="1.75"/>
      </g>
    </svg>`;
    cursors.set(direction, `url("data:image/svg+xml,${encodeURIComponent(svg)}") 12 12, auto`);
  }
  return cursors.get(direction);
}

export function hitTest(rect, px, py, visible, touch) {
  const dx = px - rect.left - rect.width / 2, dy = py - rect.top - rect.height / 2;
  const gapX = Math.abs(dx) - rect.width / 2, gapY = Math.abs(dy) - rect.height / 2;
  const gap = Math.max(gapX, gapY);
  if (visible) {
    // The intersection of two edge bands is a square centered on the corner.
    // Narrow every band equally for tiny crops so the center remains draggable.
    const reach = Math.min(touch ? 22 : 16, rect.width / 3, rect.height / 3);
    const x = gapX >= -reach ? Math.sign(dx) : 0;
    const y = gapY >= -reach ? Math.sign(dy) : 0;
    if (gap > reach) {
      return { mode: "rotate", cursor: rotationCursor(Math.atan2(y, x)) };
    }
    if (x || y) {
      const direction = (y < 0 ? "n" : y ? "s" : "") + (x < 0 ? "w" : x ? "e" : "");
      return { mode: "resize", x, y, cursor: direction + "-resize" };
    }
  }
  if (gap <= 0) return { mode: "move", cursor: "move" };
}
