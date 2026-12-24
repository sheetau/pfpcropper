import { h, render } from "preact";
import { MetalBadge } from "metal-fx";

export function setupBadge() {
  const surface = document.querySelector(".metal-badge");
  const reflectionTargets = [{ current: document.querySelector(".brand-link.monapad") }];
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let visible = false;

  function updateBadge() {
    render(visible && !motion.matches ? h(MetalBadge, { theme: "dark", reflectionTargets }, "") : null, surface);
  }

  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    updateBadge();
  });
  observer.observe(surface);
  motion.addEventListener("change", updateBadge);
  return () => {
    observer.disconnect();
    motion.removeEventListener("change", updateBadge);
    render(null, surface);
  };
}
