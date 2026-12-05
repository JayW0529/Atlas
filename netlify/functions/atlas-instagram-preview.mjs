const usernamePattern = /^[a-z0-9_](?:[a-z0-9_.]{0,28}[a-z0-9_])?$/;
const maxPreviewBytes = 768_000;

async function readPreview(response) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let size = 0;
  let html = "";
  try {
    while (size < maxPreviewBytes) {
      const { done, value } = await reader.read();
      if (done) return html + decoder.decode();
      html += decoder.decode(value.subarray(0, maxPreviewBytes - size), { stream: true });
      size += value.length;
    }
    return html + decoder.decode();
  } finally {
    reader.cancel().catch(() => {});
  }
}

async function lookupPreview(username) {
  try {
    const preview = await fetch("https://www.instagram.com/" + username + "/embed/", {
      headers: { Accept: "text/html", "Accept-Language": "en-US,en;q=0.9" },
      redirect: "manual",
      signal: AbortSignal.timeout(4500),
    });
    if (!preview.ok || !preview.headers.get("content-type")?.startsWith("text/html")) {
      preview.body?.cancel().catch(() => {});
      return preview.status === 404 || preview.status === 410 ? "unavailable" : "unknown";
    }
    const html = await readPreview(preview);
    if (/\bclass=["'][^"']*\bebmMessage\b/i.test(html)) return "unavailable";
    if (html.includes("edge_followed_by") && html.includes("edge_owner_to_timeline_media")) return "available";
  } catch {
    // Leave the native profile card visible if the provider is unreachable.
  }
  return "unknown";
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
  if (params.size !== 1 || !usernamePattern.test(username ?? "")) {
    return new Response(null, { status: 400 });
  }

  const status = await lookupPreview(username);
  const ttl = status === "available" ? 1800 : status === "unavailable" ? 180 : 45;
  return Response.json({ status }, { headers: {
    "Access-Control-Allow-Origin": origin,
    "Cache-Control": "public, max-age=30",
    "Netlify-CDN-Cache-Control": "public, durable, max-age=" + ttl,
    Vary: "Origin",
  } });
}

export const config = { path: "/atlas-api/instagram-preview" };
