import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { animatedImageBytes, discordInviteCode, socialFieldLimits, uploadedImageLength, validState } from "./state-validation.js";

const stateFile = "data/atlas.json";
const shaPattern = /^[a-f0-9]{40}$/i;
const imagePattern = /^data:image\/(webp|png|jpeg|gif);base64,([A-Za-z0-9+/]+=*)$/;
const maxStateBytes = 4_000_000;
const sessionDuration = 8 * 60 * 60;

class EditorError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function configuration() {
  const repository = process.env.ATLAS_REPOSITORY?.trim() ?? "";
  const githubToken = process.env.ATLAS_GITHUB_TOKEN?.trim() ?? "";
  const password = process.env.ATLAS_EDITOR_PASSWORD ?? "";
  if (!/^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(repository) || /\/\.{1,2}$/.test(repository) ||
      !githubToken || password.length < 8 || password.length > 255) {
    throw new EditorError("The editor service needs its Netlify settings.", 503);
  }

  const [owner] = repository.split("/");
  const origin = new URL(process.env.ATLAS_SITE_URL || "https://" + owner.toLowerCase() + ".github.io").origin;
  if (!origin.startsWith("https://")) throw new EditorError("The Atlas site URL must use HTTPS.", 503);
  const branch = process.env.ATLAS_BRANCH?.trim() || undefined;
  const sessionKey = createHmac("sha256", githubToken)
    .update("Atlas editor session v1\0" + repository + "\0" + origin + "\0" + password).digest();
  return { repository, githubToken, password, origin, branch, sessionKey };
}

function equalPasswords(left, right) {
  const digest = value => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(left), digest(right));
}

function signature(config, value) {
  return createHmac("sha256", config.sessionKey).update(value).digest("hex");
}

function issueSession(config) {
  const expiry = Math.floor(Date.now() / 1000) + sessionDuration;
  const message = expiry + "." + randomBytes(16).toString("hex");
  return message + "." + signature(config, message);
}

function signedIn(request, config) {
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.match(/^Bearer (\d{10,12})\.([a-f0-9]{32})\.([a-f0-9]{64})$/);
  if (!token || Number(token[1]) <= Date.now() / 1000) return false;
  return timingSafeEqual(Buffer.from(token[3], "hex"), Buffer.from(signature(config, token[1] + "." + token[2]), "hex"));
}

function json(body, status = 200, cors = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", "Vary": "Origin", ...cors } });
}

async function readJson(request, limit) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json") || !request.body) {
    throw new EditorError("Expected a JSON request.", 400);
  }
  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new EditorError("The request is too large to save.", 413);
      }
      chunks.push(Buffer.from(value));
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new EditorError("The editor could not read the request.", 400);
    }
  } finally {
    reader.releaseLock();
  }
}

function github(config, route, options = {}) {
  return fetch("https://api.github.com/repos/" + config.repository + "/" + route, {
    method: options.method ?? "GET",
    redirect: "error",
    headers: {
      Accept: options.accept ?? "application/vnd.github+json",
      Authorization: "Bearer " + config.githubToken,
      "X-GitHub-Api-Version": "2026-03-10",
      ...(options.body && { "Content-Type": "application/json" }),
    },
    body: options.body && JSON.stringify(options.body),
  });
}

function contents(config, file) {
  return "contents/" + file + (config.branch ? "?ref=" + encodeURIComponent(config.branch) : "");
}

function checkGithub(response) {
  if (response.ok) return;
  if (response.status === 429 || response.headers.has("retry-after") || response.headers.get("x-ratelimit-remaining") === "0") {
    throw new EditorError("GitHub is limiting requests. Please try again in a moment.", 429);
  }
  if (response.status === 401 || response.status === 403 || response.status === 404) {
    throw new EditorError("Check the GitHub token, repository, and branch in the Netlify service settings.", 503);
  }
  if (response.status === 409 || response.status === 422) {
    throw new EditorError("GitHub rejected the save. Copy unsaved edits before reloading if someone changed the site elsewhere.", 409);
  }
  throw new EditorError("GitHub could not complete the request. Please try again.", 503);
}

async function loadState(config) {
  const response = await github(config, contents(config, stateFile), { accept: "application/vnd.github.object+json" });
  checkGithub(response);
  const file = await response.json();
  if (file.type !== "file" || !shaPattern.test(file.sha ?? "")) {
    throw new EditorError("The repository needs the Atlas data file at data/atlas.json.", 503);
  }
  let data = file;
  if (file.encoding !== "base64") {
    const blob = await github(config, "git/blobs/" + file.sha);
    checkGithub(blob);
    data = await blob.json();
  }
  if (data.encoding !== "base64") throw new EditorError("GitHub didn't return readable Atlas data.", 503);
  return { state: JSON.parse(Buffer.from(data.content, "base64").toString("utf8")), revision: file.sha };
}

async function saveState(config, input) {
  const { state, revision } = input ?? {};
  if (!validState(state) || !shaPattern.test(revision ?? "")) {
    throw new EditorError("Check orbit settings, page names, and images before saving.", 400);
  }
  const bytes = Buffer.from(JSON.stringify(state, null, 2) + "\n");
  if (bytes.length > maxStateBytes) throw new EditorError("The portfolio data file is too large.", 413);
  const response = await github(config, "contents/" + stateFile, {
    method: "PUT",
    body: {
      message: "Update Atlas portfolio [skip netlify]",
      content: bytes.toString("base64"),
      sha: revision,
      branch: config.branch,
    },
  });
  checkGithub(response);
  const saved = await response.json();
  if (!shaPattern.test(saved.content?.sha ?? "")) throw new EditorError("GitHub did not return the saved revision.", 503);
  return { revision: saved.content.sha };
}

async function saveImage(config, source) {
  const image = typeof source === "string" && source.length <= uploadedImageLength && imagePattern.exec(source);
  if (!image) throw new EditorError("Choose a JPG, PNG, WebP, or GIF image under 2 MB.", 400);
  const bytes = Buffer.from(image[2], "base64");
  if (bytes.length > animatedImageBytes) throw new EditorError("Choose an image under 2 MB.", 413);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const extension = image[1] === "jpeg" ? "jpg" : image[1];
  const file = "assets/uploads/" + hash + "." + extension;
  const check = () => github(config, contents(config, file));
  const existing = await check();
  if (existing.status === 404) {
    const uploaded = await github(config, "contents/" + file, {
      method: "PUT",
      body: { message: "Add Atlas portfolio image [skip netlify]", content: image[2], branch: config.branch },
    });
    if (!uploaded.ok) {
      const conflict = uploaded.status === 409 || uploaded.status === 422;
      if (!conflict || !(await check()).ok) checkGithub(uploaded);
    }
  } else {
    checkGithub(existing);
  }
  return { src: "./" + file };
}

async function discordAvatar(guild) {
  if (!/^\d{15,22}$/.test(guild.id ?? "") || !/^(?:a_)?[a-f0-9]{32}$/i.test(guild.icon ?? "")) return undefined;
  const url = "https://cdn.discordapp.com/icons/" + guild.id + "/" + guild.icon + ".png?size=128";
  try {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(4500) });
    if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "image/png") return undefined;
    const size = Number(response.headers.get("content-length"));
    if (size > 180000) return undefined;
    const bytes = Buffer.from(await response.arrayBuffer());
    return bytes.length > 0 && bytes.length <= 180000 ? "data:image/png;base64," + bytes.toString("base64") : undefined;
  } catch {
    return undefined;
  }
}

async function discordProfile(input) {
  const code = discordInviteCode(input?.invite);
  if (!code) throw new EditorError("Enter a Discord server invite link or code.", 400);
  const api = "https://discord.com/api/v10/invites/" + encodeURIComponent(code) + "?with_counts=true";
  let data;
  try {
    const response = await fetch(api, {
      headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(6000),
    });
    if (response.status === 404) throw new EditorError("This Discord invite is invalid or expired. Use a current server invite.", 404);
    if (response.status === 429) throw new EditorError("Discord is limiting requests. Try again in a moment.", 429);
    if (!response.ok) throw new EditorError("Discord did not return the server preview.", 502);
    data = await response.json();
  } catch (error) {
    if (error instanceof EditorError) throw error;
    throw new EditorError("Discord could not be reached. Try again in a moment.", 502);
  }
  const guild = data?.guild;
  if (!guild || typeof guild.name !== "string" || !guild.name.trim()) {
    throw new EditorError("This invite does not expose a server profile. Try a server invite.", 422);
  }
  const count = value => Number.isSafeInteger(value) && value >= 0 ? String(value) : undefined;
  return {
    name: guild.name.trim().slice(0, socialFieldLimits.name),
    bio: typeof guild.description === "string" ? guild.description.trim().slice(0, socialFieldLimits.bio) : undefined,
    followers: count(data.approximate_member_count),
    online: count(data.approximate_presence_count),
    avatarData: await discordAvatar(guild),
    linkUrl: "https://discord.gg/" + code,
  };
}
export async function handleEditor(request, resource) {
  if (new URL(request.url).pathname !== "/atlas-api/" + resource) {
    return json({ error: "This editor route is unavailable." }, 404);
  }
  let cors = {};
  try {
    const config = configuration();
    if (request.headers.get("origin") !== config.origin) {
      return json({ error: "Open the configured GitHub Pages site to edit Atlas." }, 403);
    }
    cors = { "Access-Control-Allow-Origin": config.origin };
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: {
        ...cors, "Vary": "Origin",
        "Access-Control-Allow-Methods": resource === "state" ? "PUT, OPTIONS" : "POST, OPTIONS",
        "Access-Control-Allow-Headers": "authorization, content-type",
        "Access-Control-Max-Age": "600",
      } });
    }
    if (resource === "login" && request.method === "POST") {
      const { password } = (await readJson(request, 2048)) ?? {};
      if (typeof password !== "string" || password.length > 255 || !equalPasswords(password, config.password)) {
        return json({ error: "That editor password didn't match." }, 401, cors);
      }
      const portfolio = await loadState(config);
      return json({ ...portfolio, session: issueSession(config) }, 200, cors);
    }
    if (!signedIn(request, config)) {
      return json({ error: "Your editor session expired. Open Settings and enter your password." }, 401, cors);
    }
    if (resource === "discord" && request.method === "POST") {
      const input = await readJson(request, 4096);
      return json(await discordProfile(input), 200, cors);
    }
    if (resource === "state" && request.method === "PUT") {
      return json(await saveState(config, await readJson(request, maxStateBytes + 512)), 200, cors);
    }
    if (resource === "images" && request.method === "POST") {
      const input = await readJson(request, uploadedImageLength + 64);
      return json(await saveImage(config, input?.src), 200, cors);
    }
    return json({ error: "This editor route is unavailable." }, 404, cors);
  } catch (error) {
    if (error instanceof EditorError) return json({ error: error.message }, error.status, cors);
    return json({ error: "The editor service could not complete the request. Check its Netlify settings and try again." }, 503, cors);
  }
}
