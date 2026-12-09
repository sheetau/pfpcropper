import { h, render } from "preact";
import { MetalBadge } from "metal-fx";

const surface = document.querySelector(".metal-badge");
const reflectionTargets = [{ current: document.querySelector(".brand-link.monapad") }];
const motion = matchMedia("(prefers-reduced-motion: reduce)");
let visible = false;

function updateBadge() {
  render(visible && !motion.matches ? h(MetalBadge, { theme: "dark", reflectionTargets }, "") : null, surface);
}

new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  updateBadge();
}).observe(surface);
motion.addEventListener("change", updateBadge);
