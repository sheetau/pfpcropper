import { listen, onLeave } from "./lifecycle.js";

const ready = "image-transfer-ready";
const timeoutMs = 60000;

// Open during the click, then wait for both the PNG and the receiving tab.
export async function sendImage(link, source, name, createPng) {
  const target = link.getAttribute("aria-label");
  const tab = window.open(link.href + "#from-" + source, "_blank");
  if (!tab) {
    alert(`Allow pop-ups to open ${target} in a new tab.`);
    return;
  }
  let timeout, onReady;
  try {
    const loaded = new Promise((resolve, reject) => {
      onReady = event => {
        if (event.origin === location.origin && event.source === tab && event.data === ready) resolve();
      };
      window.addEventListener("message", onReady);
      timeout = setTimeout(() => reject(new Error(`${target} did not respond`)), timeoutMs);
    });
    const [blob] = await Promise.all([createPng(), loaded]);
    tab.postMessage(new File([blob], name, { type: "image/png" }), location.origin);
  } catch (error) {
    if (!tab.closed) {
      console.error("Could not send image:", error);
      alert(`The image could not be opened in ${target}.`);
    }
  } finally {
    clearTimeout(timeout);
    window.removeEventListener("message", onReady);
  }
}

export function receiveImage(source, loadFile) {
  if (location.hash !== "#from-" + source) return;
  history.replaceState(null, "", location.pathname + location.search);
  const sender = window.opener;
  if (!sender) return;
  window.opener = null;
  const timeout = setTimeout(() => window.removeEventListener("message", receive), timeoutMs);
  function receive(event) {
    if (event.origin !== location.origin || event.source !== sender || !(event.data instanceof File)) return;
    clearTimeout(timeout);
    window.removeEventListener("message", receive);
    loadFile(event.data);
  }
  listen(window, "message", receive);
  onLeave(() => clearTimeout(timeout));
  sender.postMessage(ready, location.origin);
}
