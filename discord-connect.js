export const discordStatePattern = /^\d{10}\.[a-f0-9]{48}\.[a-f0-9]{64}$/;
export const discordChannel = state => "atlas-discord:" + state;

function awaitAuthorization(popup, url, state, signal) {
  return new Promise((resolve, reject) => {
    const channel = new BroadcastChannel(discordChannel(state));
    const timer = setTimeout(() => finish(new Error("Discord authorization timed out. Connect again.")), 300_000);
    const abort = () => finish(signal.reason);

    function finish(error, result) {
      clearTimeout(timer);
      channel.close();
      signal.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve(result);
    }
    signal.addEventListener("abort", abort, { once: true });
    channel.addEventListener("message", event => finish(null, event.data), { once: true });
    try {
      popup.location.replace(url);
    } catch {
      finish(new Error("Could not open Discord. Try connecting again."));
    }
  });
}

export async function authorizeDiscord(request, signal) {
  const popup = window.open("about:blank", "_blank", "popup,width=560,height=740");
  if (!popup) throw new Error("Allow the Discord sign-in window and click Connect Discord again.");
  popup.opener = null;
  try {
    popup.document.title = "Connect Discord";
    popup.document.body?.append("Opening Discord…");
    const redirectUri = new URL("./discord-connect.html", import.meta.url).href;
    const { authorizationUrl, state } = await request({ action: "start", redirectUri });
    signal.throwIfAborted();
    const url = new URL(authorizationUrl);
    if (url.origin !== "https://discord.com" || url.pathname !== "/oauth2/authorize" ||
        !discordStatePattern.test(state) || url.searchParams.get("state") !== state ||
        url.searchParams.get("redirect_uri") !== redirectUri) {
      throw new Error("Atlas could not verify the Discord sign-in link.");
    }
    const reply = await awaitAuthorization(popup, url.href, state, signal);
    if (reply?.error === "access_denied") throw new Error("Discord authorization was cancelled.");
    if (!reply?.code) throw new Error("Discord could not authorize this connection. Please try again.");
    const profile = await request({ action: "finish", redirectUri, state, code: reply.code, issuer: reply.issuer });
    signal.throwIfAborted();
    return profile;
  } finally {
    popup.close();
  }
}