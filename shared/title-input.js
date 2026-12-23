// Touch devices keep native links and CSS feedback without loading the glass
// engine. Match its segmented hit test, including the 70px tracking margin
// for a press that started outside the current segment.
function touchTarget(gesture, x, y) {
  const { rect, segments, sliding } = gesture;
  if (!sliding && (x < -70 || x >= rect.width + 70 || y < -70 || y >= rect.height + 70)) return -1;
  const index = segments.findIndex(edge => x <= edge);
  return index < 0 ? segments.length - 1 : index;
}

export function setupTitleInput(bar, lens, wake, settled) {
  const links = [...bar.querySelectorAll("a")];
  const current = links.findIndex(link => link.hasAttribute("aria-current"));
  let gesture, pending, suppressClick = false;

  function hover(index) {
    if (!lens || gesture || pending) return;
    lens.hover(index);
    wake();
  }

  for (const [index, link] of links.entries()) {
    link.addEventListener("pointerenter", () => hover(index));
    link.addEventListener("pointerdown", event => {
      if (gesture || pending || event.defaultPrevented || event.button !== 0 || !event.isPrimary) return;
      suppressClick = false;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const rect = bar.getBoundingClientRect();
      const sliding = index === current;
      hover(null);
      gesture = {
        id: event.pointerId, start: index, target: index, rect, sliding,
        x: event.clientX, y: event.clientY,
        segments: lens ? null : links.map(item => item.getBoundingClientRect().right - rect.left),
      };
      bar.dataset.tracking = lens ? (sliding ? "slide" : "press") : "touch";
      if (lens) {
        lens.press(index, { x: event.clientX - rect.left, y: event.clientY - rect.top });
        wake();
      } else link.dataset.tracked = "";
      link.setPointerCapture(event.pointerId);
    });
  }
  bar.addEventListener("pointerleave", () => hover(null));

  function move(event) {
    if (gesture?.id !== event.pointerId) return;
    // A vertical pull or a touch drag within the current link must not reset the page.
    if (gesture.sliding && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 4) {
      gesture.dragged = true;
    }
    const x = event.clientX - gesture.rect.left, y = event.clientY - gesture.rect.top;
    if (lens) {
      lens.move({ x, y });
      wake();
    } else {
      const next = touchTarget(gesture, x, y);
      if (gesture.target === next) return;
      links[gesture.target]?.removeAttribute("data-tracked");
      links[next]?.setAttribute("data-tracked", "");
      gesture.target = next;
      gesture.dragged = true;
    }
  }

  async function navigate(link) {
    const request = { link };
    pending = request;
    bar.dataset.tracking = "settle";
    link.dataset.tracked = "";
    if (lens) await settled();
    else await Promise.allSettled(link.getAnimations().map(animation => animation.finished));
    if (pending !== request) return;
    link.click();
  }

  function end(commit) {
    if (!gesture) return false;
    const { start, target, dragged } = gesture;
    const moved = dragged || lens?.dragging;
    const selected = lens ? lens.release(commit) : target;
    gesture = null;
    delete bar.dataset.tracking;
    links[target]?.removeAttribute("data-tracked");
    wake?.();
    // Capture sends the browser's click back to the pressed link. Keep it
    // for simple taps (including reset), never for a drag back to this page.
    suppressClick = !commit || moved || selected !== start;
    if (commit && suppressClick && selected !== current && links[selected]) navigate(links[selected]);
    return true;
  }

  bar.addEventListener("pointermove", move);
  bar.addEventListener("pointerup", event => {
    if (gesture?.id !== event.pointerId) return;
    move(event);
    end(true);
  });
  for (const type of ["pointercancel", "lostpointercapture"]) {
    bar.addEventListener(type, event => {
      if (gesture?.id === event.pointerId) end(false);
    });
  }
  bar.addEventListener("click", event => {
    if (suppressClick && event.detail) event.preventDefault();
  }, true);
  function cancel() {
    if (!pending) return end(false);
    delete pending.link.dataset.tracked;
    delete bar.dataset.tracking;
    pending = null;
    lens?.select(current);
    wake?.();
    return true;
  }
  window.addEventListener("blur", cancel);
  // A back/forward cache restore keeps the lens and link DOM alive.
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    cancel();
    lens?.select(current, false);
    wake?.();
  });
  return cancel;
}
