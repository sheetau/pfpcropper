import { isTyping } from "./keyboard-shortcuts.js";
import { setupHintMotion } from "./hint-motion.js";

const aliases = { Control: "Ctrl", Meta: "⌘", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", "-": "−" };

function setupKeycaps(signal) {
  const presses = new Map();

  function hold(source, cap) {
    if (!presses.has(source)) presses.set(source, new Set());
    presses.get(source).add(cap);
    cap.classList.add("is-pressed");
  }

  function release(source) {
    const caps = presses.get(source);
    if (!caps) return;
    presses.delete(source);
    for (const cap of caps) {
      if (![...presses.values()].some(others => others.has(cap))) cap.classList.remove("is-pressed");
    }
  }

  document.addEventListener("pointerdown", event => {
    const cap = event.target.closest("kbd");
    if (!cap || event.button !== 0) return;
    event.preventDefault();
    cap.setPointerCapture(event.pointerId);
    hold(event.pointerId, cap);
  }, { signal });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    window.addEventListener(type, event => release(event.pointerId), { capture: true, signal });
  }
  window.addEventListener("blur", () => {
    for (const source of presses.keys()) release(source);
  }, { signal });
  window.addEventListener("keyup", event => {
    release(event.code || event.key);
    if (!event.shiftKey) release("Shift");
    if (!event.ctrlKey) release("Control");
    if (!event.metaKey) release("Meta");
    // macOS may omit keyup for other keys released while Command was down.
    if (event.key === "Meta" && !event.metaKey) {
      for (const source of presses.keys()) {
        if (typeof source === "string" && source.startsWith("Meta+")) release(source);
      }
    }
    release("Meta+" + (event.code || event.key));
  }, { capture: true, signal });
  window.addEventListener("keydown", event => {
    if (event.repeat) return;
    if (event.isComposing || event.altKey || (event.ctrlKey && event.metaKey)) return;
    if (["Control", "Meta", "Shift"].includes(event.key)) return;
    if (isTyping(event) && !((event.ctrlKey || event.metaKey) && ["o", "s"].includes(event.key.toLowerCase()))) return;

    // The Merger zoom control uses the same physical key for "=" and "+".
    const zoomPlus = event.ctrlKey && event.key === "+" && (event.code === "Equal" || event.code === "NumpadAdd");
    const key = zoomPlus ? "=" : (aliases[event.key] || (event.key.length === 1 ? event.key.toUpperCase() : event.key));
    const keys = [];
    if (event.ctrlKey || event.metaKey) keys.push("Ctrl");
    if (event.shiftKey && !zoomPlus) keys.push("Shift");
    keys.push(key);
    const chord = keys.join("+");
    for (const group of document.querySelectorAll(".shortcut-list [data-chords], .control-hint.is-visible .is-current [data-chords]")) {
      // "Control" denotes a literal Ctrl binding. "Ctrl" also accepts Command.
      const matches = group.dataset.chords.split(" ").some(binding =>
        (event.ctrlKey ? binding.replace(/^Control\+/, "Ctrl+") : binding) === chord
      );
      if (!matches) continue;
      for (const cap of group.querySelectorAll("kbd")) {
        const label = cap.textContent === "⌘" ? "Ctrl" : cap.textContent;
        if (!keys.includes(label) || !cap.getClientRects().length) continue;
        let source = event.code || event.key;
        if (label === "Ctrl") source = event.metaKey ? "Meta" : "Control";
        else if (label === "Shift") source = "Shift";
        else if (event.metaKey) source = "Meta+" + source;
        hold(source, cap);
      }
    }
  }, { capture: true, signal });
}

export function setupControlHints() {
  const hover = matchMedia("(any-hover: hover)");
  const hasGuide = Boolean(document.querySelector(".shortcut-list"));
  if (hasGuide) setupKeycaps();
  let hints, pointerFocus, fromPointer = false;

  function syncHover() {
    if (hover.matches) hints ??= createTooltip(hasGuide);
    else if (hints) {
      hints.destroy();
      hints = undefined;
    }
  }
  hover.addEventListener("change", syncHover);
  syncHover();

  function clearPointerFocus() {
    pointerFocus?.removeAttribute("data-pointer-focus");
    pointerFocus = null;
  }
  function markPointerFocus(target) {
    clearPointerFocus();
    pointerFocus = target.closest("button, a[href], input[type=range], [tabindex]");
    if (pointerFocus) pointerFocus.dataset.pointerFocus = "";
  }
  document.addEventListener("pointerdown", event => {
    fromPointer = true;
    if (event.target.closest("kbd")) return;
    markPointerFocus(event.target);
    hints?.hide();
  }, true);
  document.addEventListener("keydown", event => {
    fromPointer = false;
    if (event.key === "Tab") clearPointerFocus();
    if (event.key === "Escape") hints?.hide();
  }, true);
  document.addEventListener("focusin", event => {
    if (fromPointer) markPointerFocus(event.target);
    else {
      clearPointerFocus();
      hints?.showFocused(event.target);
    }
  });
  return container => hints?.dismissWithin(container);
}

function createTooltip(hasGuide) {
  const controller = new AbortController();
  const { signal } = controller;
  if (!hasGuide) setupKeycaps(signal);
  const tip = document.createElement("div");
  tip.className = "control-hint";
  tip.id = "control-hint";
  tip.setAttribute("role", "tooltip");
  const clip = document.createElement("div");
  clip.className = "hint-clip";
  tip.append(clip);
  document.body.append(tip);
  const motion = setupHintMotion(tip, signal);

  const selector = "[data-tooltip], [data-keys]";
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  let anchor, content, hoverTarget, timer;
  let pointerPosition, moveFrame;
  const observer = new ResizeObserver(() => position());
  const changes = new MutationObserver(() => render(false));

  function position(switching = false) {
    if (!anchor || !content) return;
    // A badge can position the hint while its control handles hover and focus.
    const reference = anchor.querySelector("[data-tooltip-anchor]") ?? anchor;
    let bounds = reference.getBoundingClientRect();
    if (!anchor.isConnected || !bounds.width || !bounds.height || bounds.bottom < 0 || bounds.top > innerHeight) return hide();
    if (pointerPosition?.target === anchor) bounds = pointerPosition.bounds;
    const gap = parseFloat(getComputedStyle(content).columnGap);
    // Measure the natural content, independently of the bubble's animated size.
    const natural = content.getBoundingClientRect();
    const width = natural.width + 2 * motion.strokeWidth, height = natural.height + 2 * motion.strokeWidth;
    const center = bounds.left + bounds.width / 2;
    const left = Math.max(gap, Math.min(center - width / 2, document.documentElement.clientWidth - width - gap));
    const roomBelow = innerHeight - bounds.bottom;
    const below = bounds.top < height + gap && roomBelow > bounds.top;
    const top = below ? bounds.bottom + gap : bounds.top - height - gap;
    const viewportHeight = innerHeight, viewportWidth = document.documentElement.clientWidth;
    motion.place({
      x: left + width / 2,
      y: Math.max(gap, Math.min(top, viewportHeight - height - gap)) + height / 2,
      w: width, h: height, anchorX: center, side: below ? -1 : 1,
      gap, viewportWidth, viewportHeight,
      radius: parseFloat(getComputedStyle(tip).borderTopLeftRadius),
    }, switching === true);
  }

  function makeKeys(bindings) {
    const keys = document.createElement("span");
    keys.className = "hint-keys";
    for (const binding of bindings.split(" ")) {
      if (binding === "/") {
        keys.append(" / ");
        continue;
      }
      const chord = document.createElement("span");
      chord.dataset.chords = binding;
      for (const token of binding.split("+")) {
        const cap = document.createElement("kbd");
        cap.textContent = token === "Ctrl" && mac ? "⌘" : (aliases[token] || token);
        if (cap.textContent === "⌘") cap.className = "command-key";
        chord.append(cap);
      }
      keys.append(chord);
    }
    return keys;
  }

  function makeContent(labels, bindings) {
    const layer = document.createElement("div");
    layer.className = "hint-content";
    layer.dataset.bindings = bindings;
    const shortcuts = bindings.split("\n");
    labels.forEach((label, index) => {
      const row = document.createElement("div");
      row.className = "hint-row";
      const caption = document.createElement("span");
      caption.textContent = label;
      row.append(caption);
      if (shortcuts[index]) row.append(makeKeys(shortcuts[index]));
      layer.append(row);
    });
    return layer;
  }

  function render(switching) {
    if (!anchor) return;
    if (anchor.matches(":disabled")) return hide();
    const label = anchor.dataset.tooltip || anchor.getAttribute("aria-label");
    if (!label) return hide();
    const labels = label.split("\n");
    const bindings = anchor.dataset.keys || "";
    if (content && !switching && content.dataset.bindings === bindings && content.childElementCount === labels.length) {
      labels.forEach((text, i) => {
        const caption = content.children[i].firstElementChild;
        if (caption.textContent !== text) caption.textContent = text;
      });
    } else {
      const old = content;
      content = makeContent(labels, bindings);
      clip.append(content);
      observer.observe(content);
      if (old) {
        observer.unobserve(old);
        if (switching) {
          old.inert = true;
          old.setAttribute("aria-hidden", "true");
          old.classList.remove("is-current");
          Promise.allSettled(old.getAnimations().map(animation => animation.finished)).then(() => old.remove());
        } else {
          old.remove();
        }
      }
      // Establish the incoming layer's zero opacity before starting its fade.
      if (switching) getComputedStyle(content).opacity;
      content.classList.add("is-current");
    }
    position(switching);
  }

  function detachAnchor() {
    if (!anchor) return;
    observer.unobserve(anchor);
    changes.disconnect();
    const ids = (anchor.getAttribute("aria-describedby") || "").split(" ").filter(id => id && id !== tip.id);
    if (ids.length) anchor.setAttribute("aria-describedby", ids.join(" "));
    else anchor.removeAttribute("aria-describedby");
    anchor = null;
  }

  function hide() {
    clearTimeout(timer);
    cancelAnimationFrame(moveFrame);
    moveFrame = 0;
    pointerPosition = null;
    hoverTarget = undefined;
    detachAnchor();
    motion.stop();
    tip.classList.remove("is-visible");
  }

  function show(target) {
    clearTimeout(timer);
    if (!target.isConnected || target.matches(":disabled, [inert] *")) return hide();
    if (target === anchor) return;
    const switching = Boolean(anchor) || parseFloat(getComputedStyle(tip).opacity) > 0;
    detachAnchor();
    anchor = target;
    render(switching);
    if (!anchor) return;
    anchor.setAttribute("aria-describedby", [anchor.getAttribute("aria-describedby"), tip.id].filter(Boolean).join(" "));
    tip.classList.add("is-visible");
    observer.observe(anchor);
    changes.observe(anchor, { attributes: true, attributeFilter: ["aria-label", "data-tooltip", "data-keys", "disabled"] });
  }

  function hover(event) {
    if (event.pointerType === "touch" || event.buttons) return;
    const target = event.target.closest(selector);
    if (target?.hasAttribute("data-tooltip-at-pointer")) {
      pointerPosition = { target, bounds: new DOMRect(event.clientX, event.clientY, 0, 0) };
      if (target === anchor && !moveFrame) {
        moveFrame = requestAnimationFrame(() => {
          moveFrame = 0;
          position();
        });
      }
    }
    if (target === hoverTarget) return;
    clearTimeout(timer);
    hoverTarget = target;
    if (target && target !== anchor) {
      if (anchor || parseFloat(getComputedStyle(tip).opacity) > 0) show(target);
      else timer = setTimeout(() => { if (target.matches(":hover")) show(target); }, 220);
    } else if (!target && anchor) timer = setTimeout(hide, 100);
  }
  document.addEventListener("pointerover", hover, { signal });
  document.addEventListener("pointermove", hover, { passive: true, signal });
  document.addEventListener("pointerout", event => {
    if (!event.relatedTarget) hide();
  }, { signal });
  document.addEventListener("focusout", event => {
    if (event.target === anchor) hide();
  }, { signal });
  document.addEventListener("scroll", position, { capture: true, passive: true, signal });
  document.addEventListener("dragenter", hide, { signal });
  window.addEventListener("blur", hide, { signal });
  window.addEventListener("resize", position, { signal });
  return {
    hide,
    showFocused(element) {
      const target = element.closest(selector);
      if (target) show(target);
    },
    dismissWithin(container) {
      if (container.contains(anchor) || container.contains(hoverTarget)) hide();
    },
    destroy() {
      hide();
      controller.abort();
      observer.disconnect();
      tip.remove();
    },
  };
}
