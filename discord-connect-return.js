import { discordChannel, discordStatePattern } from "./discord-connect.js";

const params = new URLSearchParams(location.search);
const state = params.get("state");
const status = document.getElementById("discord-return-status");
history.replaceState(null, "", location.pathname);
if (discordStatePattern.test(state ?? "")) {
  const channel = new BroadcastChannel(discordChannel(state));
  channel.postMessage({ code: params.get("code"), error: params.get("error"), issuer: params.get("iss") });
  channel.close();
  status.textContent = "You can return to Atlas to finish connecting.";
  setTimeout(() => window.close(), 100);
} else {
  status.textContent = "Open Atlas to start a new Discord connection.";
}