import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { discordCardMode, socialFieldLimits, validDiscordConnection } from "./state-validation.js";

const discord = "https://discord.com";
const tokenEndpoint = discord + "/api/v10/oauth2/token";
const idPattern = /^\d{15,22}$/;
const assetPattern = /^(?:a_)?[0-9a-f]{32}$/i;
const statePattern = /^(\d{10})\.([a-f0-9]{48})\.([a-f0-9]{64})$/;
const maxImageBytes = 1_800_000;

export class DiscordConnectError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function stateProof(config, state, auth, redirectUri) {
  return createHmac("sha256", config.sessionKey)
    .update(["discord-connect", state, auth, redirectUri].join("\0")).digest();
}

function verifier(config, state) {
  return createHmac("sha256", config.sessionKey).update("discord-pkce\0" + state).digest("base64url");
}

function registeredRedirect(config, value) {
  const repository = config.repository.split("/")[1];
  const allowed = [config.origin + "/discord-connect.html", config.origin + "/" + repository + "/discord-connect.html"];
  if (!allowed.includes(value)) {
    throw new DiscordConnectError("Open the configured Atlas address before connecting Discord.", 400);
  }
  return value;
}

async function getImage(path, extension, size) {
  try {
    const response = await fetch("https://cdn.discordapp.com/" + path + "." + extension + "?size=" + size, {
      redirect: "error", signal: AbortSignal.timeout(4500),
    });
    const mime = response.headers.get("content-type")?.split(";")[0];
    if (!response.ok || mime !== "image/" + extension ||
        Number(response.headers.get("content-length")) > maxImageBytes) return undefined;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > maxImageBytes) return undefined;
    return "data:" + mime + ";base64," + bytes.toString("base64");
  } catch {
    return undefined;
  }
}

function assetPath(folder, user, hash, size) {
  if (typeof hash !== "string" || !assetPattern.test(hash)) return undefined;
  return { path: folder + "/" + user.id + "/" + hash, size, extension: hash.startsWith("a_") ? "gif" : "webp" };
}

function cdnUrl(asset) {
  return asset ? "https://cdn.discordapp.com/" + asset.path + "." + asset.extension + "?size=" + asset.size : null;
}

async function downloadAsset(asset) {
  if (!asset) return undefined;
  return await getImage(asset.path, asset.extension, asset.size) ??
    (asset.extension === "gif" ? await getImage(asset.path, "webp", asset.size) : undefined);
}

async function requestProfile(accessToken) {
  const response = await fetch(discord + "/api/v10/users/@me", {
    headers: { Authorization: "Bearer " + accessToken }, redirect: "error", signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw new DiscordConnectError("Discord could not return your profile. Try connecting again.", 502);
  const user = await response.json();
  if (typeof user.id !== "string" || !idPattern.test(user.id) || typeof user.username !== "string" || !user.username.trim()) {
    throw new DiscordConnectError("Discord returned an incomplete profile.", 502);
  }
  const name = typeof user.global_name === "string" && user.global_name.trim() ? user.global_name : user.username;
  const defaultAvatar = /^[0-9]{4}$/.test(user.discriminator ?? "") && user.discriminator !== "0000"
    ? Number(user.discriminator) % 5 : Number((BigInt(user.id) >> 22n) % 6n);
  const avatar = assetPath("avatars", user, user.avatar, 128) ??
    { path: "embed/avatars/" + defaultAvatar, extension: "png", size: 128 };
  const banner = assetPath("banners", user, user.banner, 512);
  return {
    profile: {
      name: name.trim().slice(0, socialFieldLimits.name),
      handle: user.username.trim().slice(0, socialFieldLimits.handle),
      linkUrl: discord + "/users/" + user.id,
      avatarUrl: cdnUrl(avatar),
      bannerUrl: cdnUrl(banner),
    },
    avatar,
    banner,
  };
}

function credentials() {
  const clientId = process.env.ATLAS_DISCORD_CLIENT_ID?.trim();
  const clientSecret = process.env.ATLAS_DISCORD_CLIENT_SECRET?.trim();
  if (!idPattern.test(clientId ?? "") || !clientSecret) {
    throw new DiscordConnectError("Set ATLAS_DISCORD_CLIENT_ID and ATLAS_DISCORD_CLIENT_SECRET in Netlify to connect Discord.", 503);
  }
  return { clientId, clientSecret };
}

function tokenKey(config, credentials) {
  return createHmac("sha256", credentials.clientSecret)
    .update(["atlas-discord-sync", config.repository, config.origin, credentials.clientId].join("\0")).digest();
}

function seal(token, key, id) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(id));
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map(bytes => bytes.toString("base64url")).join(".");
}

function unseal(value, key, id) {
  const [iv, tag, data] = value.split(".").map(part => Buffer.from(part, "base64url"));
  const cipher = createDecipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(data), cipher.final()]).toString("utf8");
}

async function openConnections() {
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name: "atlas-discord-connections", consistency: "strong" });
}

async function exchangeToken(settings, body) {
  const response = await fetch(tokenEndpoint, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(7000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: settings.clientId, client_secret: settings.clientSecret, ...body }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || typeof result?.access_token !== "string" || typeof result.token_type !== "string" || result.token_type.toLowerCase() !== "bearer") {
    const error = new DiscordConnectError("Discord could not authorize this connection. Check your Discord app settings or reconnect.", 502);
    error.needsAuthorization = result?.error === "invalid_grant";
    throw error;
  }
  return result;
}

export async function syncedDiscordProfile(id) {
  if (!validDiscordConnection(id)) return null;
  const store = await openConnections();
  const stored = await store.get(id, { type: "json" });
  if (!stored) return null;
  const { name, handle, linkUrl, avatarUrl, bannerUrl } = stored.profile;
  return { name, handle, linkUrl, avatarUrl, bannerUrl, needsAuthorization: stored.needsAuthorization === true };
}

async function refreshConnection(store, id, settings, key) {
  const entry = await store.getWithMetadata(id, { type: "json" });
  if (!entry?.data.refresh || entry.data.needsAuthorization || Date.now() - entry.data.checkedAt < 60_000) return;
  const record = entry.data;
  if (record.refreshingUntil > Date.now()) return;

  // Prevent repeated invocations from refreshing the same token concurrently.
  const lease = await store.setJSON(id, { ...record, refreshingUntil: Date.now() + 45_000 }, { onlyIfMatch: entry.etag });
  if (!lease.modified) return;
  let oldToken;
  try {
    oldToken = unseal(record.refresh, key, id);
  } catch {
    await store.setJSON(id, { profile: record.profile, needsAuthorization: true, createdAt: record.createdAt }, { onlyIfMatch: lease.etag });
    return;
  }

  let grant;
  try {
    grant = await exchangeToken(settings, { grant_type: "refresh_token", refresh_token: oldToken });
  } catch (error) {
    if (!error.needsAuthorization) throw error;
    await store.setJSON(id, { profile: record.profile, needsAuthorization: true, createdAt: record.createdAt }, { onlyIfMatch: lease.etag });
    return;
  }

  // Save the rotated token even if the following profile request fails.
  const refresh = grant.refresh_token ? seal(grant.refresh_token, key, id) : record.refresh;
  const saved = await store.setJSON(id, { ...record, refresh }, { onlyIfMatch: lease.etag });
  if (!saved.modified) return;
  const { profile } = await requestProfile(grant.access_token);
  if (profile.linkUrl !== record.profile.linkUrl) {
    await store.setJSON(id, { profile: record.profile, needsAuthorization: true, createdAt: record.createdAt }, { onlyIfMatch: saved.etag });
    return;
  }
  await store.setJSON(id, { profile, refresh, createdAt: record.createdAt, checkedAt: Date.now() }, { onlyIfMatch: saved.etag });
}

export async function refreshDiscordProfiles(config, state) {
  if (!process.env.ATLAS_DISCORD_CLIENT_ID || !process.env.ATLAS_DISCORD_CLIENT_SECRET) return;
  const settings = credentials();
  const key = tokenKey(config, settings);
  const active = new Set(state.pages.flatMap(page => page.blocks
    .filter(block => block.type === "social" && block.platform === "discord" && discordCardMode(block) === "personal")
    .map(block => block.discordConnection).filter(validDiscordConnection)));
  const store = await openConnections();
  const { blobs } = await store.list();
  const checked = await Promise.allSettled(blobs.map(async ({ key: id }) => {
    if (!validDiscordConnection(id)) return;
    if (active.has(id)) {
      await refreshConnection(store, id, settings, key);
      return;
    }
    const orphan = await store.get(id, { type: "json" });
    if (orphan && Date.now() - orphan.createdAt > 2 * 86_400_000) await store.delete(id);
  }));
  if (checked.some(result => result.status === "rejected")) {
    throw new Error("At least one Discord profile could not be refreshed. Atlas kept the last available profile.");
  }
}

export async function discordConnect(config, auth, input) {
  if (input?.action === "disconnect") {
    if (!validDiscordConnection(input.id)) throw new DiscordConnectError("This Discord connection is invalid.", 400);
    const store = await openConnections();
    await store.delete(input.id);
    return {};
  }
  const settings = credentials();
  const { clientId } = settings;
  const redirectUri = registeredRedirect(config, input?.redirectUri);
  if (input?.action === "start") {
    const expires = Math.floor(Date.now() / 1000) + 300;
    const nonce = randomBytes(24).toString("hex");
    const state = expires + "." + nonce + "." + stateProof(config, expires + "." + nonce, auth, redirectUri).toString("hex");
    const authorization = new URL(discord + "/oauth2/authorize");
    authorization.search = new URLSearchParams({
      client_id: clientId, response_type: "code", scope: "identify", redirect_uri: redirectUri,
      state, code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier(config, state)).digest("base64url"),
    });
    return { authorizationUrl: authorization.href, state };
  }

  const { code, state, issuer } = input ?? {};
  const parsed = typeof state === "string" && statePattern.exec(state);
  if (input?.action !== "finish" || !parsed || Number(parsed[1]) <= Date.now() / 1000 ||
      typeof code !== "string" || !/^[a-zA-Z0-9._~-]{1,256}$/.test(code) ||
      (issuer !== undefined && issuer !== null && issuer !== discord) ||
      !timingSafeEqual(Buffer.from(parsed[3], "hex"), stateProof(config, parsed[1] + "." + parsed[2], auth, redirectUri))) {
    throw new DiscordConnectError("This Discord connection expired or could not be verified. Connect again.", 400);
  }

  const grant = await exchangeToken(settings, { grant_type: "authorization_code", code, redirect_uri: redirectUri,
    code_verifier: verifier(config, state) });
  const { profile, avatar, banner } = await requestProfile(grant.access_token);
  let connection;
  if (typeof grant.refresh_token === "string" && grant.refresh_token) {
    const store = await openConnections();
    const id = randomBytes(16).toString("hex");
    const now = Date.now();
    const result = await store.setJSON(id, { profile, refresh: seal(grant.refresh_token, tokenKey(config, settings), id),
      createdAt: now, checkedAt: now }, { onlyIfNew: true });
    if (result.modified) connection = id;
  }
  const [avatarData, bannerData] = await Promise.all([downloadAsset(avatar), downloadAsset(banner)]);
  return { ...profile, avatarData, bannerData, connection };
}