import { upgradeState } from "./model.js";
import { mediaMaxBytes, mediaPartBytes, validState } from "./netlify/state-validation.js";

let editorSession = null;
let pendingWrite = Promise.resolve();
const imagePreviews = new Map();
const mediaPreviews = new Map();
const stagedAssets = new Map();
const sessionPattern = /^\d{10,12}\.[a-f0-9]{32}\.[a-f0-9]{64}$/;
const json = (body, status = 200) => Response.json(body, { status });

async function editorService() {
  const response = await fetch("./github-pages.json", { cache: "no-store" });
  if (!response.ok) throw new Error("The editor connection settings could not be loaded.");
  const config = await response.json();
  if (!config.editorService) throw new Error("Set the Netlify editor service address in github-pages.json.");
  if (typeof config.editorService !== "string" ||
      !/^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.netlify\.app\/?$/i.test(config.editorService.trim())) {
    throw new Error("Enter the HTTPS netlify.app address of your editor service.");
  }
  return new URL(config.editorService).origin;
}

function checkedState(value) {
  if (value === null) return null;
  const state = upgradeState(value);
  if (!validState(state)) throw new Error("The Atlas data file contains invalid page or orbit settings.");
  return state;
}

export function imageSource(source) {
  return imagePreviews.get(source) ?? source;
}

export function mediaSource(source) {
  return mediaPreviews.get(source) ?? source;
}

const profiles = new Map();

export function readSyncedDiscordProfile(id) {
  const saved = profiles.get(id);
  if (saved?.expires > Date.now()) return saved.promise;
  const promise = (async () => {
    const host = await editorService();
    const response = await fetch(host + "/atlas-api/discord-profile?id=" + encodeURIComponent(id), {
      credentials: "omit", redirect: "error",
    });
    return response.ok ? response.json() : null;
  })().catch(() => null);
  profiles.set(id, { promise, expires: Date.now() + 60_000 });
  return promise;
}

export async function readInstagramPreview(username, showPosts, featured = []) {
  try {
    const query = new URLSearchParams({ profile: username.toLowerCase(), mode: showPosts ? "feed" : "header" });
    for (const url of featured) query.append("post", new URL(url).pathname.replace(/^\/|\/$/g, ""));
    const host = await editorService();
    const response = await fetch(host + "/atlas-api/instagram-preview?" + query, {
      credentials: "omit", redirect: "error",
    });
    if (response.ok) return await response.json();
  } catch {
    // The card can still show its saved details and profile link.
  }
  return { status: "unknown" };
}

export function clearSyncedDiscordProfile(id) {
  profiles.delete(id);
}

function encodedPart(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result.split(",")[1]), { once: true });
    reader.addEventListener("error", () => reject(new Error("Atlas could not read this file.")), { once: true });
    reader.readAsDataURL(blob);
  });
}

export async function uploadMedia(file, kind, onProgress) {
  const extension = file.name.split(".").at(-1).toLowerCase();
  if (!(extension === "mp4" || (kind === "audio" && extension === "mp3"))) {
    throw new Error(kind === "audio" ? "Choose an MP3 or MP4." : "Choose an MP4 video.");
  }
  if (!file.size || file.size > mediaMaxBytes) throw new Error("Choose a file up to 20 MB.");
  async function send(body) {
    const response = await requestAtlas("media", { method: "POST", body });
    const result = await response.json().catch(() => null);
    if (!result || !response.ok) throw new Error(result?.error ?? "Atlas could not upload this file.");
    return result;
  }
  const parts = [];
  for (let offset = 0; offset < file.size; offset += mediaPartBytes) {
    const end = Math.min(offset + mediaPartBytes, file.size);
    const content = await encodedPart(file.slice(offset, end));
    const result = await send({ action: "part", content });
    parts.push(result.part);
    onProgress?.(Math.round(100 * end / file.size));
  }
  const { src, ticket } = await send({ action: "finish", extension, parts, stage: true });
  if (!ticket) throw new Error("The editor service did not prepare this file for saving.");
  stagedAssets.set(src, ticket);
  if (!mediaPreviews.has(src)) {
    const mime = extension === "mp3" ? "audio/mpeg" : kind === "audio" ? "audio/mp4" : "video/mp4";
    mediaPreviews.set(src, URL.createObjectURL(file.slice(0, file.size, mime)));
  }
  return src;
}

async function unlock(body) {
  const host = await editorService();
  const response = await fetch(host + "/atlas-api/login", {
    method: "POST",
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: body?.password }),
  });
  if (!response.ok) return response;
  const result = await response.json();
  if (!sessionPattern.test(result.session ?? "")) throw new Error("Netlify didn't return an editor session.");
  if (result.publishMode !== "manual") {
    return json({ error: "Wait for Netlify to publish the matching Atlas update, then unlock again." }, 503);
  }
  const state = checkedState(result.state);
  editorSession = { host, token: result.session };
  return json({ state, revision: result.revision, signedIn: true });
}

async function write(resource, method, body, session) {
  if (editorSession !== session) return json({ error: "Open Settings and enter your editor password." }, 401);
  const response = await fetch(session.host + "/atlas-api/" + resource, {
    method,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.token },
    body: JSON.stringify(body),
  });
  if (response.status === 401 && editorSession === session) editorSession = null;
  if (response.ok && resource === "images") {
    const result = await response.clone().json();
    if (!result.ticket) return json({ error: "The editor service did not prepare this image for saving." }, 503);
    stagedAssets.set(result.src, result.ticket);
    imagePreviews.set(result.src, body.src);
  }
  return response;
}

export async function requestAtlas(resource, { method = "GET", body } = {}) {
  try {
    if (resource === "state" && method === "GET") {
      const response = await fetch("./data/atlas.json", { cache: "no-store" });
      if (!response.ok) throw new Error("The published Atlas data file could not be loaded.");
      return json({ state: checkedState(await response.json()), revision: "seed", signedIn: false });
    }
    if (resource === "unlock" && method === "POST") return await unlock(body);
    if (["discord", "discord-connect"].includes(resource) && method === "POST") {
      const session = editorSession;
      if (!session) return json({ error: "Open Settings and enter your editor password." }, 401);
      return await write(resource, method, body, session);
    }
    if ((resource === "state" && method === "PUT") || (["images", "media"].includes(resource) && method === "POST")) {
      const session = editorSession;
      if (!session) return json({ error: "Open Settings and enter your editor password." }, 401);
      const task = pendingWrite.then(async () => {
        if (resource === "images") return write(resource, method, { ...body, stage: true }, session);
        if (resource !== "state") return write(resource, method, body, session);
        const referenced = new Set(body.state.pages.flatMap(page =>
          page.blocks.flatMap(({ src, avatar, banner, qrCode }) => [src, avatar, banner, qrCode]),
        ));
        const assets = Object.fromEntries([...stagedAssets].filter(([src]) => referenced.has(src)));
        const response = await write(resource, method, { ...body, publishMode: "manual", assets }, session);
        if (response.ok) stagedAssets.clear();
        return response;
      });
      pendingWrite = task.catch(() => {});
      return await task;
    }
    return json({ error: "This Atlas request is unavailable." }, 404);
  } catch (error) {
    return json({
      error: error instanceof TypeError
        ? "Atlas could not reach the editor service. Check the Netlify address and project visibility."
        : error.message,
    }, 503);
  }
}
