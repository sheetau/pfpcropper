import { onLeave } from "../shared/lifecycle.js";
import { IDENTITY_CURVE, MAX_CURVE_POINTS, sampleCurve } from "./tone-curve.js";
import { valueStep } from "../shared/range-steps.js";

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function setupCurveEditor(editor, onChange) {
  const graph = editor.querySelector(".curve-graph");
  const plot = graph.querySelector(".curve-plot");
  const line = plot.querySelector(".curve-line");
  const dots = plot.querySelector(".curve-points");
  let points = IDENTITY_CURVE, selected = 0, drag = null, frame = 0;
  let paintedCurve;

  onLeave(() => cancelAnimationFrame(frame));

  function limits() {
    return [selected ? points[selected - 1][0] + 1 : 0,
      selected + 1 < points.length ? points[selected + 1][0] - 1 : 255];
  }

  function draw() {
    frame = 0;
    if (paintedCurve !== points) {
      line.setAttribute("points", Array.from(sampleCurve(points), (y, x) => x + "," + (255 - y).toFixed(3)).join(" "));
      paintedCurve = points;
    }
    while (dots.childElementCount > points.length) dots.lastChild.remove();
    points.forEach(([x, y], index) => {
      const dot = dots.children[index] ?? dots.appendChild(document.createElementNS(plot.namespaceURI, "path"));
      // A round, non-scaling cap stays circular in the rectangular plot.
      dot.setAttribute("d", `M${x} ${255 - y}h0`);
      dot.classList.toggle("selected", index === selected);
    });
    const [x, y] = points[selected];
    graph.setAttribute("aria-label", `RGB tone curve, point ${selected + 1} of ${points.length}, input ${x}, output ${y}`);
  }

  function redraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function change(next) {
    points = next;
    onChange(points);
    redraw();
  }

  function move(x, y) {
    const point = [clamp(x, ...limits()), clamp(y, 0, 255)];
    if (points[selected].every((value, i) => value === point[i])) return;
    change(points.with(selected, point));
  }

  function insert(index, point) {
    selected = index;
    change(points.toSpliced(index, 0, point));
  }

  function remove() {
    if (!selected || selected === points.length - 1) return;
    const index = selected--;
    change(points.toSpliced(index, 1));
  }

  function levels(event, rect) {
    return [clamp(Math.round(255 * (event.clientX - rect.left) / rect.width), 0, 255),
      clamp(Math.round(255 * (rect.bottom - event.clientY) / rect.height), 0, 255)];
  }

  graph.addEventListener("pointerdown", event => {
    if (event.button !== 0 || drag) return;
    const rect = plot.getBoundingClientRect();
    const point = levels(event, rect);
    const original = points, originalSelection = selected;
    let distance = event.pointerType === "touch" ? 14 : 7;
    let index = -1;
    points.forEach(([x, y], i) => {
      const d = Math.hypot(rect.left + x / 255 * rect.width - event.clientX,
        rect.bottom - y / 255 * rect.height - event.clientY);
      if (d <= distance) { distance = d; index = i; }
    });
    if (index < 0) {
      index = points.findIndex(([x]) => x >= point[0]);
      if (index < 0) return;
      if (points[index][0] !== point[0]) {
        if (!index || points.length >= MAX_CURVE_POINTS) return;
        insert(index, point);
      }
    }
    selected = index;
    drag = { id: event.pointerId, index, original, originalSelection, removed: null, x: event.clientX, y: event.clientY };
    graph.setPointerCapture(event.pointerId);
    redraw();
  });

  function track(event) {
    if (event.pointerId !== drag?.id || (event.clientX === drag.x && event.clientY === drag.y)) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    const rect = graph.getBoundingClientRect();
    const outside = drag.x < rect.left - 15 || drag.x > rect.right + 15 ||
      drag.y < rect.top - 15 || drag.y > rect.bottom + 15;
    if (outside && (drag.removed || (selected > 0 && selected < points.length - 1))) {
      if (!drag.removed) {
        drag.removed = points[selected];
        remove();
      }
      return;
    }
    if (drag.removed) {
      insert(drag.index, drag.removed);
      drag.removed = null;
    }
    move(...levels(event, plot.getBoundingClientRect()));
  }
  graph.addEventListener("pointermove", track);
  graph.addEventListener("pointerup", event => {
    if (event.pointerId !== drag?.id) return;
    track(event);
    drag = null;
  });
  graph.addEventListener("lostpointercapture", cancelDrag);
  graph.addEventListener("pointercancel", cancelDrag);
  graph.addEventListener("dragcancel", cancelDrag);
  function cancelDrag(event) {
    if (event.pointerId !== drag?.id) return;
    event.preventDefault();
    selected = drag.originalSelection;
    change(drag.original);
    drag = null;
  }

  graph.addEventListener("keydown", event => {
    if (event.ctrlKey || event.metaKey || event.altKey || drag) return;
    const [x, y] = points[selected];
    const step = valueStep(event.shiftKey);
    switch (event.key) {
      case "[": selected = Math.max(0, selected - 1); break;
      case "]": selected = Math.min(points.length - 1, selected + 1); break;
      case "ArrowLeft": move(x - step, y); break;
      case "ArrowRight": move(x + step, y); break;
      case "ArrowDown": move(x, y - step); break;
      case "ArrowUp": move(x, y + step); break;
      case "Backspace":
      case "Delete": remove(); break;
      case "Insert": {
        const i = Math.min(selected + 1, points.length - 1);
        const mid = Math.floor((points[i - 1][0] + points[i][0]) / 2);
        if (points.length < MAX_CURVE_POINTS && mid > points[i - 1][0]) insert(i, [mid, Math.round(sampleCurve(points)[mid])]);
        break;
      }
      default: return;
    }
    redraw();
    event.preventDefault();
  });
  draw();
  return function restore(next = IDENTITY_CURVE) {
    drag = null;
    selected = 0;
    points = next;
    redraw();
  };
}
