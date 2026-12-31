import { leavePage, onLeave, pageSignal } from "./lifecycle.js";
import { resetControlHints } from "./control-hints.js";
import { glassScene, prepareTitle, updateTitle } from "./tool-title.js";

const bar = document.querySelector(".page-title-group");
const glassRoot = document.getElementById("glass-root");
const links = [...bar.querySelectorAll("a")];
const routes = new Map(links.map((link, index) => [link.pathname, index]));
const routeFor = url => routes.get(url.pathname.replace(/\/index\.html$/, "/"));
// The loaders follow the same order as the persistent title links.
const [cropper, , merger] = links;
const modules = [
  () => import("../cropper/main.js"),
  () => import("../imageeditor/main.js"),
  () => import("../imagemerger/main.js"),
  () => import("../icoconverter/main.js"),
];
const metadata = [
  "title", 'meta[name="description"]', 'meta[property^="og:"]', 'meta[name^="twitter:"]',
  'link[rel="canonical"]', 'link[rel="icon"]', 'script[type="application/ld+json"]',
].join(", ");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let current = links.findIndex(link => link.hasAttribute("aria-current"));
// Own only the page markup. The glass engine and hints add their own
// persistent nodes to the body after startup.
let contents = [...document.body.children].filter(el => el.localName !== "script");
let stopBadge, loading, transition;

// These links outlive the document URL used to resolve their relative paths.
for (const link of document.head.querySelectorAll("link[href]")) link.href = link.href;
for (const link of links) link.href = link.href;
for (const image of bar.querySelectorAll("img")) image.src = image.src;

function resolveLinkIcons() {
  for (const icon of document.querySelectorAll("#links use")) {
    icon.setAttribute("href", new URL(icon.getAttribute("href"), location.href).href);
  }
}
resolveLinkIcons();

function loadAvatar(link, threeD) {
  if (link === merger) {
    return threeD ? import("../imagemerger/book-mark-3d.js") : import("../imagemerger/book-mark.js");
  }
  if (link === cropper && threeD) return import("../cropper/header-3d.min.js");
}

async function loadTool(index, url) {
  const link = links[index];
  const [tool, header, avatar] = await Promise.all([
    modules[index](),
    link === merger ? null : import("../cropper/header.min.js"),
    loadAvatar(link, url.searchParams.get("avatar") === "3d"),
  ]);
  return () => {
    if (header && !stopBadge) stopBadge = header.setupBadge();
    if (link === cropper) {
      const face = link.querySelector(".cropper-avatar");
      onLeave(avatar ? avatar.setupAvatar(face) : header.setupEyeTracker(face));
    } else if (link === merger) {
      avatar.setupMark(link.querySelector(".merger-avatar"));
    }
    tool.mount(pageSignal());
  };
}

async function readPage(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw Error("Page unavailable");
  const doc = new DOMParser().parseFromString(await response.text(), "text/html");
  if (!doc.querySelector("#glass-root .page-title-group")) throw Error("Missing tool title");
  const styles = new Set([...doc.head.querySelectorAll("link[data-tool-style]")]
    .map(sheet => new URL(sheet.getAttribute("href"), url).href));
  const loaded = new Set([...document.head.querySelectorAll("link[data-tool-style]")].map(sheet => sheet.href));
  return { doc, styles, missing: [...styles].filter(href => !loaded.has(href)) };
}

// Keep shared styles in place. Load only missing sheets and enable them
// together with the new markup, so the old page never uses the next CSS.
async function preparePage(url, signal) {
  const { doc, styles, missing } = await readPage(url, { signal });
  signal.throwIfAborted();
  // The address can change again (including Back) before this head is removed.
  for (const link of doc.head.querySelectorAll("link[rel=icon]")) {
    link.href = new URL(link.getAttribute("href"), url).href;
  }
  await Promise.all(missing.map(href => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.media = "not all";
    link.dataset.toolStyle = "";
    return new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => {
        link.remove();
        reject(signal.reason);
      }, { once: true });
      link.addEventListener("load", resolve, { once: true });
      link.addEventListener("error", reject, { once: true });
      document.head.append(link);
    });
  }));
  return { doc, styles };
}

// Keep only the browser's HTTP and module caches warm. Never retain a
// destination document, install its styles or mount a tool speculatively.
const cold = new Set(links.keys());
cold.delete(current);
let idlePending = false;

function canWarm() {
  return cold.size > 0 && !loading && !document.hidden && navigator.onLine && !navigator.connection?.saveData;
}

async function warmPage(url) {
  const low = { priority: "low" };
  const { missing } = await readPage(url, low);
  // A click may already have started loading these sheets at normal priority.
  if (loading || document.hidden) return;
  await Promise.all(missing.map(async href => {
    const response = await fetch(href, low);
    await response.arrayBuffer();
  }));
}

async function warmTool(index) {
  if (!cold.has(index) || !canWarm()) return;
  cold.delete(index);
  const url = new URL(links[index].href);
  // Importing resolves the module graph without calling the returned mount.
  // A failed speculation must not trigger navigation or its error fallback.
  await Promise.allSettled([loadTool(index, url), warmPage(url)]);
}

function warmWhenIdle() {
  if (idlePending || !canWarm()) return;
  idlePending = true;
  const run = async () => {
    idlePending = false;
    const speed = navigator.connection?.effectiveType;
    if (!canWarm() || transition || (speed && speed !== "4g")) return;
    if (document.querySelector("#cropper.has-image, #icon-preview.has-image, #initial-drop[hidden]")) return;
    await warmTool(cold.values().next().value);
    warmWhenIdle();
  };
  setTimeout(() => {
    if (window.requestIdleCallback) requestIdleCallback(run);
    else run();
  }, 350);
}

function move(element, placeholder) {
  const parent = placeholder.parentNode;
  if (parent.moveBefore) parent.moveBefore(element, placeholder);
  else parent.insertBefore(element, placeholder);
  placeholder.remove();
}

function replaceLogo(link, logo) {
  const previous = link.firstElementChild;
  if (logo.matches(".ico-avatar, .editor-avatar")) return;
  const image = logo.matches("img") ? logo : logo.querySelector("img");
  if (image) image.src = image.src;
  if (glassScene || reduced.matches) {
    previous.replaceWith(logo);
    return;
  }
  // Touch layouts have no glass texture to blend into.
  previous.style.position = "absolute";
  previous.before(logo);
  const timing = { duration: 200, easing: "ease-in-out" };
  logo.animate({ opacity: [0, 1], mixBlendMode: "plus-lighter" }, timing);
  const fade = previous.animate({ opacity: [1, 0], mixBlendMode: "plus-lighter" }, timing);
  fade.onfinish = fade.oncancel = () => previous.remove();
}

function swap({ doc, styles }, index, mount) {
  const related = document.getElementById("links");
  const previous = contents;
  resetControlHints();
  leavePage();
  if (links[index] === merger) {
    stopBadge?.();
    stopBadge = null;
  }
  document.body.className = "";
  document.documentElement.lang = doc.documentElement.lang;
  document.head.querySelectorAll(metadata).forEach(el => el.remove());
  document.head.append(...doc.head.querySelectorAll(metadata));
  for (const sheet of document.querySelectorAll("link[data-tool-style]")) {
    if (styles.has(sheet.href)) sheet.media = "all";
    else sheet.remove();
  }

  const placeholder = doc.querySelector(".page-title-group");
  const nextRoot = doc.getElementById("glass-root");
  const nextLinks = doc.getElementById("links");
  doc.body.querySelectorAll("script").forEach(el => el.remove());
  contents = [...doc.body.children];
  document.body.prepend(...contents);
  // Preserve the links and their input handlers, the canvas, and the lens.
  // Only the active tool's logo has a live animation.
  const nextLinksByTool = placeholder.querySelectorAll("a");
  for (const i of [current, index]) {
    const source = nextLinksByTool[i];
    const link = links[i];
    for (const name of ["id", "class", "aria-current", "aria-label", "data-tooltip"]) {
      if (source.hasAttribute(name)) link.setAttribute(name, source.getAttribute(name));
      else link.removeAttribute(name);
    }
    link.querySelector(".tool-name").replaceWith(source.querySelector(".tool-name"));
    replaceLogo(link, source.firstElementChild);
  }
  // The scene watches only the header in the editors and the full viewport
  // in Merger. Keep the title inside the live scene throughout the swap.
  const oldChildren = [...glassRoot.children];
  glassRoot.className = nextRoot.className;
  glassRoot.append(...nextRoot.children);
  move(glassRoot, nextRoot);
  move(bar, placeholder);
  if (related && nextLinks) move(related, nextLinks);
  else if (nextLinks) resolveLinkIcons();
  for (const child of oldChildren) {
    if (child !== bar && !(child === related && nextLinks)) child.remove();
  }
  contents = contents.map(node => node === nextRoot ? glassRoot : node);
  for (const element of previous) if (element !== glassRoot) element.remove();
  current = index;
  window.scrollTo(0, 0);
  mount();
  updateTitle();
}

async function navigate(url, push) {
  const index = routeFor(url);
  if (index === undefined) return;
  loading?.abort();
  transition?.skipTransition();
  if (index === current) {
    if (loading) updateTitle();
    loading = null;
    return;
  }
  const controller = new AbortController();
  cold.delete(index);
  loading = controller;
  prepareTitle();
  try {
    const [page, mount] = await Promise.all([
      preparePage(url, controller.signal),
      loadTool(index, url),
    ]);
    // An import may finish after Back or a newer navigation has taken over.
    if (controller.signal.aborted) return;
    const commit = () => {
      if (controller.signal.aborted) return;
      loading = null;
      if (push) history.pushState(null, "", url);
      swap(page, index, mount);
    };
    if (!document.startViewTransition || reduced.matches) commit();
    else {
      const active = document.startViewTransition(commit);
      transition = active;
      await active.finished;
      if (transition === active) transition = null;
    }
    warmWhenIdle();
  } catch (error) {
    if (controller.signal.aborted) return;
    controller.abort();
    console.error("Could not switch tools", error);
    if (location.href === url.href) location.reload();
    else location.assign(url);
  }
}

const mount = await loadTool(current, new URL(location.href));
mount();
if (document.readyState === "complete") warmWhenIdle();
else window.addEventListener("load", warmWhenIdle, { once: true });
document.addEventListener("visibilitychange", warmWhenIdle);
links.forEach((link, index) => {
  let hoverTimer;
  const warm = () => warmTool(index);
  link.addEventListener("pointerenter", event => {
    if (cold.has(index) && event.pointerType === "mouse") hoverTimer = setTimeout(warm, 50);
  });
  link.addEventListener("pointerleave", () => clearTimeout(hoverTimer));
  link.addEventListener("pointerdown", event => { if (event.button === 0) warm(); });
  link.addEventListener("focus", warm);
});
bar.addEventListener("click", event => {
  const link = event.target.closest("a");
  if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey ||
      event.shiftKey || event.altKey || link.hasAttribute("aria-current")) return;
  event.preventDefault();
  navigate(new URL(link.href), true);
});
window.addEventListener("popstate", () => navigate(new URL(location.href), false));
