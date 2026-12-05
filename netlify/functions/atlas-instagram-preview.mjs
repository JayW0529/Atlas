const usernamePattern = /^[a-z0-9_](?:[a-z0-9_.]{0,28}[a-z0-9_])?$/;
const postPattern = /^(p|reel)\/([A-Za-z0-9_-]{4,40})$/;
const instagram = "https://www.instagram.com/";
const postLimit = 6;

async function readMarkup(response, limit) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let size = 0;
  let html = "";
  try {
    while (size < limit) {
      const { done, value } = await reader.read();
      if (done) return html + decoder.decode();
      html += decoder.decode(value.subarray(0, limit - size), { stream: true });
      size += value.length;
    }
    return html + decoder.decode();
  } finally {
    reader.cancel().catch(() => {});
  }
}

async function readInstagramPage(path, limit) {
  try {
    const response = await fetch(instagram + path, {
      headers: { Accept: "text/html", "Accept-Language": "en-US,en;q=0.9" },
      redirect: "manual",
      signal: AbortSignal.timeout(4200),
    });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("text/html")) {
      response.body?.cancel().catch(() => {});
      return { code: response.status, html: "" };
    }
    return { code: response.status, html: await readMarkup(response, limit) };
  } catch {
    return { code: 0, html: "" };
  }
}

function publicImage(value) {
  if (typeof value !== "string" || value.length > 3000) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port &&
        /(?:^|\.)(?:cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)) return url.href;
  } catch {}
  return undefined;
}

function decodeMeta(text) {
  return text.replace(/&(?:amp|quot|apos|lt|gt|#x[0-9a-f]+|#\d+);/gi, entity => {
    if (entity[1] === "#") {
      const hex = entity[2].toLowerCase() === "x";
      const code = parseInt(entity.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return { "&amp;": "&", "&quot;": '"', "&apos;": "'", "&lt;": "<", "&gt;": ">" }[entity.toLowerCase()] ?? entity;
  });
}

function openGraph(html) {
  const values = new Map();
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const property = /\bproperty\s*=\s*(["'])(og:[a-z]+)\1/i.exec(tag)?.[2];
    const value = /\bcontent\s*=\s*(["'])(.*?)\1/i.exec(tag)?.[2];
    if (property && value && !values.has(property.toLowerCase())) values.set(property.toLowerCase(), decodeMeta(value));
  }
  return values;
}

function profileHeader(html, username) {
  const tags = openGraph(html);
  const canonical = tags.get("og:url");
  if (tags.get("og:type") !== "profile" || canonical?.replace(/\/$/, "") !== instagram + username) return {};
  const fields = /([\d,.]+[kmb]?)\s+followers,\s*([\d,.]+[kmb]?)\s+following,\s*([\d,.]+[kmb]?)\s+posts?\b/i
    .exec(tags.get("og:description") ?? "");
  const title = tags.get("og:title")?.split(" (@" + username + ")")[0].trim();
  return { avatar: publicImage(tags.get("og:image")), name: title?.slice(0, 70),
    followers: fields?.[1], following: fields?.[2], postCount: fields?.[3] };
}

function embedProfile(html, username) {
  // Instagram's public profile renderer currently sends a JSON string in its bootstrap script.
  for (const [, script] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (!script.includes("graphql_media") || !script.includes("profile_pic_url")) continue;
    for (const [token] of script.matchAll(/"(?:\\.|[^"\\])*"/gs)) {
      if (!token.includes("graphql_media") || !token.includes("profile_pic_url")) continue;
      try {
        const { context } = JSON.parse(JSON.parse(token));
        if (context?.username?.toLowerCase() === username && Array.isArray(context.graphql_media)) return context;
      } catch {}
    }
  }
  return null;
}

function postCard(item, owner) {
  const media = item?.shortcode_media;
  const shortcode = media?.shortcode;
  if (typeof shortcode !== "string" || !/^[A-Za-z0-9_-]{4,40}$/.test(shortcode) ||
      !media.owner || String(media.owner.id) !== String(owner) ||
      media.owner.is_private || media.owner.is_unpublished) return null;
  const path = (media.is_video ? "reel/" : "p/") + shortcode;
  const previews = Array.isArray(media.display_resources) ? media.display_resources : [];
  const small = previews.find(entry => entry?.config_width >= 320 && entry.config_width <= 750);
  const image = publicImage(small?.src) ?? publicImage(media.display_url);
  return image ? { path, image } : null;
}

async function featuredPost(path) {
  const { html } = await readInstagramPage(path + "/", 64_000);
  const tags = openGraph(html);
  try {
    const canonical = new URL(tags.get("og:url"));
    const match = postPattern.exec(canonical.pathname.replace(/^\/|\/$/g, ""));
    if (canonical.origin === "https://www.instagram.com" && match?.[2] === path.split("/")[1]) {
      return { path, image: publicImage(tags.get("og:image")) };
    }
  } catch {}
  return { path };
}

async function lookupCard(username, feed, featured) {
  const [page, embed] = await Promise.all([
    readInstagramPage(username + "/", 64_000),
    feed ? readInstagramPage(username + "/embed/", 768_000) : {},
  ]);
  const header = profileHeader(page.html, username);
  const profile = embedProfile(embed.html ?? "", username);
  if (profile) {
    header.avatar ??= publicImage(profile.profile_pic_url);
    header.name ??= typeof profile.full_name === "string" ? profile.full_name.slice(0, 70) : undefined;
    if (Number.isSafeInteger(profile.followers_count)) header.followers ??= String(profile.followers_count);
    if (Number.isSafeInteger(profile.posts_count)) header.postCount ??= String(profile.posts_count);
  }
  const latest = profile?.graphql_media.slice(0, postLimit)
    .map(item => postCard(item, profile.owner_id)).filter(Boolean) ?? [];
  const thumbnails = new Map(latest.map(post => [post.path.split("/")[1], post.image]));
  const posts = featured.length ? await Promise.all(featured.map(path =>
    thumbnails.has(path.split("/")[1]) ? { path, image: thumbnails.get(path.split("/")[1]) } : featuredPost(path),
  )) : latest;

  const unavailable = embed.code === 404 || embed.code === 410 || /\bclass=["'][^"']*\bebmMessage\b/i.test(embed.html ?? "");
  const status = posts.some(post => post.image) || profile ? "available" : unavailable ? "unavailable" : "unknown";
  return { status, ...header, posts };
}

export default async function instagramPreview(request) {
  const owner = process.env.ATLAS_REPOSITORY?.split("/")[0]?.trim().toLowerCase();
  if (!owner && !process.env.ATLAS_SITE_URL) return new Response(null, { status: 503 });
  let origin;
  try {
    origin = new URL(process.env.ATLAS_SITE_URL || "https://" + owner + ".github.io").origin;
  } catch {
    return new Response(null, { status: 503 });
  }
  if (!origin.startsWith("https://") || request.headers.get("origin") !== origin) {
    return new Response(null, { status: 403 });
  }
  if (request.method !== "GET") return new Response(null, { status: 405 });

  const params = new URL(request.url).searchParams;
  const username = params.get("profile");
  const mode = params.get("mode") ?? "feed";
  const featured = params.getAll("post");
  if (!usernamePattern.test(username ?? "") || !["header", "feed"].includes(mode) ||
      [...params.keys()].some(key => !["profile", "mode", "post"].includes(key)) ||
      params.getAll("profile").length !== 1 || params.getAll("mode").length > 1 ||
      featured.length > postLimit || featured.some(path => !postPattern.test(path)) ||
      (mode === "header" && featured.length)) {
    return new Response(null, { status: 400 });
  }

  const card = await lookupCard(username, mode === "feed", featured);
  const ttl = card.status === "available" || card.avatar ? 300 : 60;
  return Response.json(card, { headers: {
    "Access-Control-Allow-Origin": origin,
    "Cache-Control": "public, max-age=30",
    "Netlify-CDN-Cache-Control": "public, durable, max-age=" + ttl,
    Vary: "Origin",
  } });
}

export const config = { path: "/atlas-api/instagram-preview" };
