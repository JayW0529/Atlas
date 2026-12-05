const imageLength = 620000;
export const mediaMaxBytes = 20_000_000;
export const mediaPartBytes = 2_000_000;
export const mediaTitleLength = 120;
const storedMediaPath = /^\.\/assets\/media\/[a-f0-9]{64}\.(?:mp3|mp4)$/;
export const animatedImageBytes = 2_000_000;
export const uploadedImageLength = Math.ceil(animatedImageBytes / 3) * 4 + 32;
const imageDataPattern = /^data:(image\/(?:webp|png|jpeg|gif));base64,([A-Za-z0-9+/]+=*)$/;
const storedImagePath = /^\.\/assets\/uploads\/[a-f0-9]{64}\.(?:webp|png|jpg|gif)$/;

const limit = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const shortText = (value, max) => typeof value === "string" && value.length <= max;
const isId = value => typeof value === "string" && /^[a-z0-9-]{1,55}$/.test(value);
const imageAssets = new Set(["./assets/galaxy.jpg", "./assets/portrait.jpg"]);
const shapes = new Set(["rectangle", "rounded", "ellipse", "circle", "crescent", "diamond", "hexagon", "custom"]);
const fonts = new Set(["segoe", "arial", "verdana", "trebuchet", "georgia", "times", "palatino", "courier"]);
const orbitIcons = new Set(["none", "sparkle", "star", "moon", "planet", "sun", "heart", "work", "notes", "camera", "contact"]);
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

function validAppearance(value) {
  if (value === undefined) return true;
  if (!isObject(value) || (value.shape !== undefined && !shapes.has(value.shape)) ||
      (value.opacity !== undefined && !limit(value.opacity, 0, 1)) ||
      (value.feather !== undefined && !limit(value.feather, 0, 48)) ||
      (value.outline !== undefined && typeof value.outline !== "boolean") ||
      (value.outlineColor !== undefined && (typeof value.outlineColor !== "string" || !/^#[0-9a-f]{6}$/i.test(value.outlineColor))) ||
      (value.outlineWidth !== undefined && !limit(value.outlineWidth, 1, 8))) return false;
  if (value.points === undefined) return value.shape !== "custom";
  return Array.isArray(value.points) && value.points.length >= 3 && value.points.length <= 12 &&
    value.points.every(point => Array.isArray(point) && point.length === 2 && point.every(coordinate => limit(coordinate, 0, 100)));
}

function validTextStyle(style) {
  if (style === undefined) return true;
  return isObject(style) &&
    (style.font === undefined || fonts.has(style.font)) &&
    (style.color === undefined || (typeof style.color === "string" && /^#[0-9a-f]{6}$/i.test(style.color))) &&
    (style.align === undefined || ["left", "center", "right"].includes(style.align)) &&
    ["bold", "italic", "underline"].every(key => style[key] === undefined || typeof style[key] === "boolean");
}

function validImageCrop(crop) {
  if (crop === undefined) return true;
  return isObject(crop) && (crop.x === undefined || limit(crop.x, 0, 100)) &&
    (crop.y === undefined || limit(crop.y, 0, 100)) && (crop.zoom === undefined || limit(crop.zoom, 1, 3));
}

function validOrbitLabel(label) {
  if (label === undefined) return true;
  return isObject(label) &&
    (label.icon === undefined || orbitIcons.has(label.icon)) &&
    (label.caption === undefined || shortText(label.caption, 36)) &&
    (label.size === undefined || limit(label.size, .7, 1.8)) &&
    (label.opacity === undefined || limit(label.opacity, 0, 1)) &&
    validTextStyle(label.textStyle);
}

function validImageLink(value) {
  if (value === undefined) return true;
  if (!shortText(value, 2048)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      url.href === value && !url.username && !url.password;
  } catch {
    return false;
  }
}

export const socialPlatforms = Object.freeze({
  facebook: "Facebook",
  instagram: "Instagram",
  wechat: "WeChat",
  discord: "Discord",
});

export const socialFieldLimits = Object.freeze({
  name: 70, handle: 65, bio: 260, signature: 120, followers: 22, following: 22, online: 22,
});


const discordInvitePattern = /^[a-z0-9_-]{1,64}$/i;

export function discordInviteCode(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  const input = value.trim();
  if (discordInvitePattern.test(input)) return input;
  try {
    const url = new URL(input.includes("://") ? input : "https://" + input);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    const host = url.hostname.replace(/^www\./, "");
    const segments = url.pathname.split("/");
    if (segments.at(-1) === "") segments.pop();
    const code = host === "discord.gg" && segments.length === 2 ? segments[1] :
      (host === "discord.com" || host === "discordapp.com") && segments.length === 3 &&
        segments[1] === "invite" ? segments[2] : "";
    return discordInvitePattern.test(code) ? code : null;
  } catch {
    return null;
  }
}
export function discordCardMode(block) {
  return block.discordMode ?? (discordInviteCode(block.linkUrl) ? "server" : "personal");
}

export function portfolioAssetPaths(state) {
  const paths = new Set();
  for (const page of state.pages) {
    for (const block of page.blocks) {
      const images = block.type === "social" ? [block.avatar, block.banner, block.qrCode] :
        block.type === "image" ? [block.src] : [];
      for (const src of images) {
        if (storedImagePath.test(src)) paths.add(src);
      }
      if ((block.type === "audio" || block.type === "video") && storedMediaPath.test(block.src)) paths.add(block.src);
    }
  }
  return paths;
}

function validImageSource(src) {
  return imageAssets.has(src) || (shortText(src, imageLength) &&
    (imageDataPattern.test(src) || storedImagePath.test(src)));
}

export const validDiscordConnection = id => typeof id === "string" && /^[a-f0-9]{32}$/.test(id);

function validSocialProfile(block) {
  return Object.hasOwn(socialPlatforms, block.platform) &&
    Object.entries(socialFieldLimits).every(([key, max]) => block[key] === undefined || shortText(block[key], max)) &&
    validImageLink(block.linkUrl) &&
    (block.instagramEmbed === undefined || typeof block.instagramEmbed === "boolean") &&
    (block.instagramPosts === undefined || (Array.isArray(block.instagramPosts) && block.instagramPosts.length <= 6 &&
      new Set(block.instagramPosts).size === block.instagramPosts.length && block.instagramPosts.every(url =>
        typeof url === "string" && /^https:\/\/www\.instagram\.com\/(?:p|reel)\/[A-Za-z0-9_-]{4,40}\/$/.test(url)))) &&
    (block.backgroundOpacity === undefined || limit(block.backgroundOpacity, 0, 1)) &&
    (block.discordMode === undefined || ["personal", "server"].includes(block.discordMode)) &&
    (block.profileAnimation === undefined || typeof block.profileAnimation === "boolean") &&
    (block.discordConnection === undefined ||
      (block.platform === "discord" && discordCardMode(block) === "personal" && validDiscordConnection(block.discordConnection))) &&
    (block.avatar === undefined || validImageSource(block.avatar)) &&
    (block.banner === undefined || validImageSource(block.banner)) &&
    (block.avatarOverride === undefined || typeof block.avatarOverride === "boolean") &&
    (block.bannerOverride === undefined || typeof block.bannerOverride === "boolean") &&
    (block.qrCode === undefined || validImageSource(block.qrCode));
}

function validBlock(block) {
  if (!block || !isId(block.id) || !validAppearance(block.appearance)) return false;
  const box = block.box;
  if (!box || !limit(box.w, .25, 100) || !limit(box.h, .25, 100) || !limit(box.x, -100, 100) || !limit(box.y, -100, 100)) return false;
  if (block.type === "text") return shortText(block.content, 3600) && limit(block.size, .7, 3) && validTextStyle(block.textStyle);
  if (block.type === "social") return validSocialProfile(block);
  if (block.type === "audio" || block.type === "video") {
    return shortText(block.title, mediaTitleLength) && typeof block.src === "string" && storedMediaPath.test(block.src) &&
      (block.type === "audio" || block.src.endsWith(".mp4")) &&
      (block.backgroundOpacity === undefined || limit(block.backgroundOpacity, 0, 1));
  }
  if (block.type !== "image" || !shortText(block.alt, 220) || !["cover", "contain"].includes(block.fit) ||
      !validImageCrop(block.crop) || !validImageLink(block.linkUrl)) return false;
  return validImageSource(block.src);
}

function validOrbitTracks(page) {
  const tracks = page.orbitTracks;
  if (tracks === undefined) return true;
  const home = page.id === "atlas";
  if (!home && page.parent !== "atlas") return false;
  return Array.isArray(tracks) && tracks.length <= 79 && tracks.every(track =>
    isObject(track) && limit(track.distance, .25, 1.35) &&
    (track.size === undefined || limit(track.size, home ? .5 : .1, .66)) &&
    (track.homeSize === undefined || (!home && limit(track.homeSize, .1, .66))) &&
    (track.speed === undefined || limit(track.speed, 0, 3))) &&
    new Set(tracks.map(track => track.distance)).size === tracks.length;
}

export function validState(state) {
  if (!state || state.canvas !== "circle" || !Array.isArray(state.pages) || state.pages.length < 1 || state.pages.length > 80) return false;
  const settings = state.settings;
  if (!settings || !/^#[0-9a-f]{6}$/i.test(settings.color) || !limit(settings.intensity, 0, 3) ||
    !limit(settings.starSize, .7, 1.5) || !limit(settings.satelliteSize, .5, .66) ||
    (settings.homeMoonSize !== undefined && !limit(settings.homeMoonSize, .1, .66)) ||
    (settings.moonSize !== undefined && !limit(settings.moonSize, .1, .66)) ||
    !limit(settings.spacing, .72, 1.24) || !limit(settings.speed, 0, 3) ||
    (settings.moonSpeed !== undefined && !limit(settings.moonSpeed, 0, 3))) return false;
  const pages = new Map();
  for (const page of state.pages) {
    if (!page || !isId(page.id) || pages.has(page.id) || !shortText(page.name, 55) || !page.name.trim() ||
      !Number.isInteger(page.theme) || !limit(page.theme, 0, 4) ||
      (page.color !== undefined && (typeof page.color !== "string" || !/^#[0-9a-f]{6}$/i.test(page.color))) ||
      (page.orbit !== undefined && (!isObject(page.orbit) || !limit(page.orbit.distance, .25, 1.35) ||
        (page.orbit.angle !== undefined && !limit(page.orbit.angle, 0, 2 * Math.PI)))) ||
      !validOrbitTracks(page) ||
      !validOrbitLabel(page.orbitLabel) ||
      (page.size !== undefined && !(page.id === "atlas" ? limit(page.size, .7, 1.5) :
        limit(page.size, page.parent === "atlas" ? .5 : .1, .66))) ||
      (page.homeSize !== undefined &&
        (page.id === "atlas" || page.parent === "atlas" || !limit(page.homeSize, .1, .66))) ||
      !Array.isArray(page.blocks) || page.blocks.length > 18 || !page.blocks.every(validBlock) ||
      new Set(page.blocks.map(block => block.id)).size !== page.blocks.length) return false;
    pages.set(page.id, page);
  }
  if (pages.get("atlas")?.parent !== null) return false;
  for (const page of pages.values()) {
    if (page.id === "atlas" || page.parent === "atlas") continue;
    if (pages.get(page.parent)?.parent !== "atlas") return false;
  }
  return true;
}
