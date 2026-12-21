export const DRAG_SNAP_DISTANCE = 8;
export const GUIDE_HOLD_MS = 380;

export function setupSnapGuides(container) {
  const lines = container.querySelectorAll("[data-snap]");
  return axes => {
    for (const line of lines) {
      const position = Number(line.dataset.snap);
      line.classList.toggle("has-x", axes?.x === position);
      line.classList.toggle("has-y", axes?.y === position);
    }
  };
}
