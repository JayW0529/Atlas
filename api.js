import { upgradeState } from "./model.js";
import { validState } from "./netlify/state-validation.js";

let editorSession = null;
let pendingWrite = Promise.resolve();
const imagePreviews = new Map();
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
    if (resource === "discord" && method === "POST") {
      const session = editorSession;
      if (!session) return json({ error: "Open Settings and enter your editor password." }, 401);
      return await write(resource, method, body, session);
    }
    if ((resource === "state" && method === "PUT") || (resource === "images" && method === "POST")) {
      const session = editorSession;
      if (!session) return json({ error: "Open Settings and enter your editor password." }, 401);
      const task = pendingWrite.then(() => write(resource, method, body, session));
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
