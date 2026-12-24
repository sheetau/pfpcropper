// Touch devices keep native links and CSS feedback without loading the glass
// engine. Match its segmented hit test, including the 70px tracking margin
// for a press that started outside the current segment.
function touchTarget(gesture, x, y) {
  const { rect, segments, sliding } = gesture;
  if (!sliding && (x < -70 || x >= rect.width + 70 || y < -70 || y >= rect.height + 70)) return -1;
  const index = segments.findIndex(edge => x <= edge);
  return index < 0 ? segments.length - 1 : index;
}

export function setupTitleInput(bar, lens, wake) {
  const links = [...bar.querySelectorAll("a")];
  let current = links.findIndex(link => link.hasAttribute("aria-current"));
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
      // On a click, start the hover fade and lens movement with the page swap.
      const click = !!lens && !sliding;
      if (!click) hover(null);
      gesture = {
        id: event.pointerId, start: index, target: index, rect, sliding, click,
        x: event.clientX, y: event.clientY,
        segments: !lens || click ? links.map(item => item.getBoundingClientRect().right - rect.left) : null,
      };
      if (!click) bar.dataset.tracking = lens ? "slide" : "touch";
      if (lens && !click) {
        lens.press(index, { x: event.clientX - rect.left, y: event.clientY - rect.top });
        wake();
      } else if (!lens) link.dataset.tracked = "";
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
      if (gesture.click) {
        const { start, rect } = gesture;
        if (touchTarget(gesture, x, y) === start) return;
        gesture.click = false;
        bar.dataset.tracking = "press";
        lens.hover(null);
        lens.press(start, { x: gesture.x - rect.left, y: gesture.y - rect.top });
      }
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

  function navigate(link, click) {
    pending = { link, click };
    if (!click) {
      bar.dataset.tracking = "settle";
      link.dataset.tracked = "";
    }
    link.click();
  }

  function end(commit) {
    if (!gesture) return false;
    const { start, target, dragged, click } = gesture;
    const moved = dragged || lens?.dragging;
    const selected = lens && !click ? lens.release(commit) : target;
    gesture = null;
    delete bar.dataset.tracking;
    links[target]?.removeAttribute("data-tracked");
    wake?.();
    // Keep native taps for touch links and for resetting the current page.
    suppressClick = !commit || click || moved || selected !== start;
    if (commit && suppressClick && selected !== current && links[selected]) navigate(links[selected], click);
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
  return {
    cancel,
    select(index) {
      const drag = pending?.link === links[index] && !pending.click;
      if (pending) delete pending.link.dataset.tracked;
      delete bar.dataset.tracking;
      pending = null;
      suppressClick = false;
      if (lens && !drag && index !== current) {
        lens.hover(null);
        lens.press(index, { x: 0, y: 0 });
        lens.release(true);
        wake();
      }
      current = index;
    },
  };
}
