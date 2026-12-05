import { upgradeState } from "./model.js";
import { validState } from "./state-validation.js";

const stateFile = "data/atlas.json";
const apiOrigin = "https://api.github.com";
const stateLimit = 4_000_000;
const imageTypes = { webp: "webp", png: "png", jpeg: "jpg" };
const shaPattern = /^[a-f0-9]{40}$/i;
const imagePreviews = new Map();
let editorSession = null;
let pendingWrite = Promise.resolve();

const json = (body, status = 200) => Response.json(body, { status });

async function editorRepository() {
  const response = await fetch("./github-pages.json", { cache: "no-store" });
  if (!response.ok) throw new Error("The GitHub Pages configuration could not be loaded.");
  const config = await response.json();
  const publishedFrom = new URL("./", import.meta.url);
  const owner = publishedFrom.hostname.match(/^([a-z0-9-]+)\.github\.io$/i)?.[1];
  const [project] = publishedFrom.pathname.split("/").filter(Boolean);
  const repository = config.repository || (owner && owner + "/" + (project || publishedFrom.hostname));

  if (typeof repository !== "string" || !/^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(repository) || repository.endsWith("/.") || repository.endsWith("/..")) {
    throw new Error("Set the owner and repository name in github-pages.json before editing.");
  }
  return { repository, branch: config.branch?.trim() || undefined };
}

function gitHub(session, route, { method = "GET", accept = "application/vnd.github+json", body } = {}) {
  const { repository, token } = session;
  return fetch(apiOrigin + "/repos/" + repository + "/" + route, {
    method,
    mode: "cors",
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    headers: {
      Accept: accept,
      Authorization: "Bearer " + token,
      "X-GitHub-Api-Version": "2026-03-10",
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  });
}

function gitHubError(response) {
  if (response.status === 401) {
    editorSession = null;
    return json({ error: "The GitHub token is invalid or expired. Open Settings to enter a new token." }, 401);
  }
  if (response.status === 429 || response.headers.has("retry-after") || response.headers.get("x-ratelimit-remaining") === "0") {
    return json({ error: "GitHub is limiting requests. Wait a moment, then try saving again." }, 429);
  }
  if (response.status === 403 || response.status === 404) {
    return json({ error: "Check that the token can read and write Contents for this repository and that the publishing branch is correct." }, response.status);
  }
  if (response.status === 409 || response.status === 422) {
    return json({ error: "GitHub rejected the commit. If the page changed elsewhere, copy unsaved edits before reloading. Check that you can commit to the publishing branch." }, 409);
  }
  return json({ error: "GitHub could not complete the request. Please try again." }, 503);
}

function checkedState(value) {
  if (value === null) return null;
  const state = upgradeState(value);
  if (!validState(state)) throw new Error("The Atlas data file contains invalid page or orbit settings.");
  return state;
}

function contentsPath(session, file) {
  const route = "contents/" + file;
  return session.branch ? route + "?ref=" + encodeURIComponent(session.branch) : route;
}

function decodeBase64(content) {
  return new TextDecoder().decode(Uint8Array.from(atob(content), char => char.charCodeAt(0)));
}

function encodeBase64(bytes) {
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
  }
  return btoa(chunks.join(""));
}

async function unlock(token) {
  if (typeof token !== "string" || !token.trim()) return json({ error: "Enter a GitHub access token." }, 400);
  const session = { ...await editorRepository(), token: token.trim() };
  const response = await gitHub(session, contentsPath(session, stateFile), { accept: "application/vnd.github.object+json" });
  if (!response.ok) return gitHubError(response);
  const file = await response.json();
  if (!shaPattern.test(file.sha) || file.type !== "file") throw new Error("The repository must contain data/atlas.json.");
  let content = file.content;
  if (file.encoding !== "base64") {
    const response = await gitHub(session, "git/blobs/" + file.sha);
    if (!response.ok) return gitHubError(response);
    const blob = await response.json();
    if (blob.encoding !== "base64") throw new Error("Atlas could not read the repository data file.");
    content = blob.content;
  }
  const state = checkedState(JSON.parse(decodeBase64(content)));
  editorSession = session;
  return json({ signedIn: true, state, revision: file.sha });
}

function queueWrite(write) {
  const task = pendingWrite.then(write);
  pendingWrite = task.catch(() => {});
  return task;
}

async function saveState(session, { state, revision } = {}) {
  if (!validState(state) || !shaPattern.test(revision ?? "")) {
    return json({ error: "Check orbit settings, page names, and image blocks before saving." }, 400);
  }
  const bytes = new TextEncoder().encode(JSON.stringify(state, null, 2) + "\n");
  if (bytes.length > stateLimit) return json({ error: "The portfolio data file is too large to save." }, 413);
  const response = await gitHub(session, "contents/" + stateFile, {
    method: "PUT",
    body: {
      message: "Update Atlas portfolio",
      content: encodeBase64(bytes),
      sha: revision,
      branch: session.branch,
    },
  });
  if (!response.ok) return gitHubError(response);
  const saved = await response.json();
  if (!shaPattern.test(saved.content?.sha ?? "")) throw new Error("GitHub did not return the saved revision.");
  return json({ revision: saved.content.sha });
}

async function saveImage(session, source) {
  const image = typeof source === "string" && source.length <= 620000 &&
    /^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/]+=*)$/.exec(source);
  if (!image) return json({ error: "Choose a JPG, PNG, or WebP image." }, 400);
  const bytes = Uint8Array.from(atob(image[2]), char => char.charCodeAt(0));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
  const file = "assets/uploads/" + hash + "." + imageTypes[image[1]];
  const src = "./" + file;
  const check = () => gitHub(session, contentsPath(session, file));

  const existing = await check();
  if (existing.status === 404) {
    const uploaded = await gitHub(session, "contents/" + file, {
      method: "PUT",
      body: { message: "Add Atlas portfolio image", content: image[2], branch: session.branch },
    });
    if (!uploaded.ok) {
      const conflict = uploaded.status === 409 || uploaded.status === 422;
      if (!conflict || !(await check()).ok) return gitHubError(uploaded);
    }
  } else if (!existing.ok) {
    return gitHubError(existing);
  }
  imagePreviews.set(src, source);
  return json({ src });
}

export function imageSource(source) {
  return imagePreviews.get(source) ?? source;
}

export async function requestAtlas(path, { method = "GET", body } = {}) {
  try {
    if (path === "state" && method === "GET") {
      const response = await fetch("./" + stateFile, { cache: "no-store" });
      if (!response.ok) throw new Error("The published Atlas data file could not be loaded.");
      return json({ state: checkedState(await response.json()), revision: "seed", signedIn: false });
    }
    if (path === "unlock" && method === "POST") return await unlock(body?.token);
    if (!editorSession) return json({ error: "Open Settings and enter a GitHub token to save." }, 401);

    const session = editorSession;
    if (path === "state" && method === "PUT") return await queueWrite(() => saveState(session, body));
    if (path === "images" && method === "POST") return await queueWrite(() => saveImage(session, body?.src));
    return json({ error: "This Atlas request is unavailable." }, 404);
  } catch (error) {
    return json({ error: error instanceof TypeError ? "Atlas could not reach GitHub. Check your connection and try again." : error.message }, 503);
  }
}
