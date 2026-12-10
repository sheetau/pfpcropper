export function setupFramePresets() {
  const input = document.getElementById("frameUrl");
  const frameUrlSelect = document.getElementById("frame-url-select");
  const frameUrlToggle = document.getElementById("frame-url-toggle");
  const frameUrlMenu = document.getElementById("frame-url-menu");
  const name = frameUrlSelect.querySelector(".frame-url-name");
  const frames = document.querySelectorAll(".frame");
  const frameUrlPresets = [
    {
      name: "Angel",
      url: "https://cdn.discordapp.com/avatar-decoration-presets/a_c86b11a49bb8057ce9c974a6f7ad658a.png",
    },
    {
      name: "Dark Roses",
      url: "https://cdn.discordapp.com/media/v1/collectibles-shop/1462116613653401775/animated",
    },
    {
      name: "Spray Doodles",
      url: "https://cdn.discordapp.com/media/v1/collectibles-shop/1506049399703474186/animated",
    },
    {
      name: "Git Gud",
      url: "https://cdn.discordapp.com/media/v1/collectibles-shop/1357589632581374042/animated",
    },
    {
      name: "LittleTwinStars",
      url: "https://cdn.discordapp.com/media/v1/collectibles-shop/1488244261362340101/animated",
    },
  ];

  function getFrameName(url) {
    if (!url) return "";
    const path = url.split(/[?#]/, 1)[0];
    const preset = frameUrlPresets.find(preset => preset.url === path);
    if (preset) return preset.name;
    const filename = path.split("/").pop();
    const stem = filename.match(/^(.+)\.(?:png|webp|gif|jpe?g|avif|svg)$/i)?.[1];
    if (!stem || /^(?:a_)?[0-9a-f]{16,}$/i.test(stem)) return "Custom frame";
    try {
      return decodeURIComponent(stem);
    } catch {
      return stem;
    }
  }

  function applyFrameUrl() {
    const url = input.value.trim();
    name.textContent = getFrameName(url);
    localStorage.setItem("frameUrl", url);
    frames.forEach((frame) => {
      frame.style.backgroundImage = url ? `url("${url}")` : "none";
    });
  }

  function setUrl(url) {
    input.value = url;
    applyFrameUrl();
  }

  function closeFrameUrlMenu() {
    frameUrlMenu.inert = true;
    frameUrlSelect.classList.remove("is-open");
    frameUrlToggle.setAttribute("aria-expanded", "false");
  }

  function toggleFrameUrlMenu() {
    const isOpen = frameUrlSelect.classList.toggle("is-open");
    frameUrlMenu.inert = !isOpen;
    frameUrlToggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
  }

  function renderFrameUrlPresets() {
    frameUrlPresets.forEach((preset) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "frame-url-option popup-menu-option";
      option.textContent = preset.name;
      option.addEventListener("click", () => {
        setUrl(preset.url);
        closeFrameUrlMenu();
      });
      frameUrlMenu.appendChild(option);
    });
  }

  renderFrameUrlPresets();

  setUrl(localStorage.getItem("frameUrl") || "");

  input.addEventListener("input", () => {
    applyFrameUrl();
  });

  frameUrlToggle.addEventListener("click", () => {
    toggleFrameUrlMenu();
  });

  document.addEventListener("click", (e) => {
    if (!frameUrlSelect.contains(e.target)) {
      closeFrameUrlMenu();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeFrameUrlMenu();
    }
  });

  return { getUrl: () => input.value, setUrl };
}
