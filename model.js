import { configuredOrbitTrack } from "./orbit-paths.js";

export const ROOT = "atlas";
export const satelliteSizeRange = { min: .5, max: .66, step: .01 };
export const moonSizeRange = { ...satelliteSizeRange, min: .1 };

export const controls = [
  ["intensity", "Starlight intensity", 0, 3, .1],
  ["starSize", "Star size", .7, 1.5, .01],
  ["spacing", "Satellite spacing", .72, 1.24, .02],
];
export const orbitSpeedRange = { min: 0, max: 3, step: .1 };

const moonDistances = [.52, .66, .80, .94, 1.08, 1.22];

export function defaultOrbitRadius(parent, index, count) {
  if (parent !== ROOT) return moonDistances[index % moonDistances.length];
  return count === 4 ? [1, .65, .91, .78][index] : [.66, .83, .98, .76, .94][index % 5];
}

export const defaults = {
  color: "#cbb1ff", intensity: 1, starSize: 1, satelliteSize: .57, homeMoonSize: .57, moonSize: .57,
  spacing: 1, speed: 1, moonSpeed: 1.5,
};

export const themes = [
  { color: "247 154 211", icon: "work" },
  { color: "150 177 255", icon: "notes" },
  { color: "129 234 220", icon: "camera" },
  { color: "255 201 137", icon: "contact" },
  { color: "190 164 255", icon: "sparkle" },
];

const glyphs = {
  sparkle: '<path d="M12 2.5 14.6 9.4 21.5 12l-6.9 2.6L12 21.5l-2.6-6.9L2.5 12l6.9-2.6L12 2.5Z"/>',
  star: '<path d="m12 2.8 2.8 5.7 6.3.9-4.55 4.45 1.1 6.25L12 17.16 6.35 20.1l1.1-6.25L2.9 9.4l6.3-.9L12 2.8Z"/>',
  moon: '<path d="M21 14.8A9 9 0 0 1 9.2 3a8.9 8.9 0 1 0 11.8 11.8Z"/>',
  planet: '<circle cx="12" cy="12" r="6.1"/><ellipse cx="12" cy="12" rx="10.6" ry="3.3" transform="rotate(-31 12 12)"/>',
  sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v3m0 13v3m9.5-9.5h-3m-13 0h-3m16.2-6.7-2.1 2.1M7.4 16.6l-2.1 2.1m13.4 0-2.1-2.1M7.4 7.4 5.3 5.3"/>',
  heart: '<path d="M12 20.1 4.8 13a4.6 4.6 0 0 1 6.5-6.5l.7.7.7-.7a4.6 4.6 0 0 1 6.5 6.5L12 20.1Z"/>',
  work: '<rect x="3" y="7.5" width="18" height="12.5" rx="2.5"/><path d="M8 7.5V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1.5M3 12a20 20 0 0 0 18 0m-9 1v2"/>',
  notes: '<path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v16H7.5A2.5 2.5 0 0 0 5 21V5.5ZM5 17a2.5 2.5 0 0 1 2.5-2H19M9 7h6m-6 4h6"/>',
  camera: '<path d="M5 7h3l1.5-2.5h5L16 7h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13.5" r="3.4"/>',
  contact: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="m4 7 8 6 8-6"/>',
  settings: '<path d="M10 3h4l.5 3 2 .9 2.6-1.4 2.1 3.5-2.3 1.9v2.2l2.3 1.9-2.1 3.5-2.6-1.4-2 .9-.5 3h-4l-.5-3-2-.9-2.6 1.4-2.1-3.5 2.3-1.9v-2.2L2.8 9l2.1-3.5 2.6 1.4 2-.9.5-3Z"/><circle cx="12" cy="12" r="3"/>',
  mouse: '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v3"/>',
  grid: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
  collapse: '<path d="M4 9h5V4m11 5h-5V4M4 15h5v5m11-5h-5v5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};

export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.55");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = glyphs[name] ?? glyphs.sparkle;
  return svg;
}

export function el(tag, { className, text, ...attributes } = {}, children = []) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  element.append(...children);
  return element;
}

export function useBox(element, box) {
  for (const [name, value] of Object.entries({ left: box.x, top: box.y, width: box.w, height: box.h })) {
    element.style.setProperty("--" + name, value + "%");
  }
}

export const bound = (value, min, max) => Math.min(max, Math.max(min, value));

export function defaultBox(type, index = 0) {
  const offset = (index % 5) * 4;
  return { x: 15 + offset, y: 18 + offset, w: type === "image" ? 36 : 48, h: type === "image" ? 40 : 29 };
}

export function upgradeState(state) {
  state.settings.moonSpeed ??= defaults.moonSpeed;
  if (state.canvas !== "circle") {
    state.canvas = "circle";
    state.settings.satelliteSize = bound(
      Math.round(state.settings.satelliteSize * defaults.satelliteSize * 100) / 100,
      satelliteSizeRange.min, satelliteSizeRange.max,
    );
    // Saved layouts used the coordinates of a centered widescreen rectangle.
    for (const page of state.pages) {
      for (const block of page.blocks) {
        const { x, y, w, h } = block.box;
        block.box = { x: 14.5 + x * .71, y: 30 + y * .4, w: w * .71, h: h * .4 };
      }
    }
  }
  state.settings.moonSize ??= state.settings.satelliteSize;
  if (state.settings.homeMoonSize === undefined) {
    state.settings.homeMoonSize = state.settings.moonSize;
    for (const page of state.pages) {
      if (page.id !== ROOT && page.parent !== ROOT && page.size !== undefined) page.homeSize ??= page.size;
    }
  }
  const root = state.pages.find(page => page.id === ROOT);
  if (root?.size !== undefined) {
    state.settings.starSize = root.size;
    delete root.size;
  }

  // Preserve previously inherited sizes as per-satellite sizes.
  for (const parent of state.pages) {
    const family = childrenOf(state, parent.id);
    const tracks = parent.orbitTracks ?? [];
    const primary = parent.id === ROOT;
    const sizeKey = primary ? "satelliteSize" : "moonSize";
    for (const [index, page] of family.entries()) {
      const distance = page.orbit?.distance ?? defaultOrbitRadius(parent.id, index, family.length);
      const track = configuredOrbitTrack(distance, tracks);
      const size = track?.size ?? state.settings[sizeKey];
      if (page.size === undefined && size !== defaults[sizeKey]) page.size = size;
      const homeSize = track?.homeSize ?? state.settings.homeMoonSize;
      if (!primary && page.homeSize === undefined && homeSize !== defaults.homeMoonSize) page.homeSize = homeSize;
    }
    for (const track of tracks) {
      delete track.size;
      delete track.homeSize;
    }
  }
  state.settings.satelliteSize = defaults.satelliteSize;
  state.settings.moonSize = defaults.moonSize;
  state.settings.homeMoonSize = defaults.homeMoonSize;
  return state;
}

export function getThemes(page) {
  const theme = themes[page.theme] ?? themes[4];
  if (!/^#[0-9a-f]{6}$/i.test(page.color ?? "")) return theme;
  return { ...theme, color: page.color.slice(1).match(/.{2}/g).map(part => Number.parseInt(part, 16)).join(" ") };
}

export function childrenOf(state, parent) {
  return state.pages.filter(page => page.parent === parent);
}

export function newPage(parent, theme) {
  return { id: crypto.randomUUID(), parent, name: "New satellite", theme, blocks: [] };
}

export const initialState = {
  canvas: "circle",
  settings: { ...defaults },
  pages: [{ id: ROOT, parent: null, name: "Demo", theme: 4, orbitLabel: { caption: "" }, blocks: [] }],
};
