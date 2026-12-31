import { setupPresetMenu } from "./preset-menu.js";

export function setupFramePresets(onEdit) {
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

  const menu = setupPresetMenu(frameUrlToggle, frameUrlMenu, frameUrlPresets, preset => {
    setUrl(preset.url);
    onEdit();
  });

  setUrl(localStorage.getItem("frameUrl") || "");

  input.addEventListener("input", () => {
    applyFrameUrl();
    onEdit();
  });

  const urls = ["", ...frameUrlPresets.map(preset => preset.url)];
  return {
    getUrl: () => input.value,
    setUrl,
    cycle(direction) {
      const current = Math.max(0, urls.indexOf(input.value.trim().split(/[?#]/, 1)[0]));
      setUrl(urls[(current + direction + urls.length) % urls.length]);
      menu.close();
      onEdit();
    },
  };
}
