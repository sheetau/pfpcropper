import { listen } from "../shared/lifecycle.js";

export function setupPresetMenu(toggle, menu, presets, select) {
  const container = menu.parentElement;
  function close() {
    menu.inert = true;
    container.classList.remove("is-open");
    toggle.setAttribute("aria-expanded", "false");
  }

  function open() {
    menu.inert = false;
    container.classList.add("is-open");
    toggle.setAttribute("aria-expanded", "true");
  }

  const options = presets.map(preset => {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "frame-url-option popup-menu-option";
    option.textContent = preset.name;
    option.addEventListener("click", () => {
      close();
      toggle.focus({ preventScroll: true });
      select(preset);
    });
    menu.append(option);
    return option;
  });

  function focusCurrent() {
    (menu.querySelector("[aria-current]") ?? options[0]).focus();
  }

  toggle.addEventListener("click", event => {
    if (!menu.inert) return close();
    open();
    if (!event.detail) focusCurrent();
  });
  toggle.addEventListener("keydown", event => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    open();
    focusCurrent();
  });
  menu.addEventListener("keydown", event => {
    const index = options.indexOf(document.activeElement);
    let next;
    if (event.key === "ArrowDown") next = (index + 1) % options.length;
    else if (event.key === "ArrowUp") next = (index + options.length - 1) % options.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = options.length - 1;
    else return;
    event.preventDefault();
    options[next].focus();
  });
  listen(document, "click", event => {
    if (!menu.inert && !container.contains(event.target)) close();
  });
  listen(document, "keydown", event => {
    if (event.key !== "Escape" || menu.inert) return;
    event.preventDefault();
    close();
    toggle.focus({ preventScroll: true });
  });
  function setCurrent(index) {
    options.forEach((option, i) => {
      if (index === i) option.setAttribute("aria-current", "true");
      else option.removeAttribute("aria-current");
    });
  }

  return { close, setCurrent };
}
