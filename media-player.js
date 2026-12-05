import { el } from "./model.js";
import { mediaSource } from "./api.js?v=20261205.10";

const time = seconds => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");

export function mediaName(block) {
  return block.title || (block.type === "audio" ? "Audio" : "Video");
}

export function updateMediaCard(card, block) {
  card.setAttribute("aria-label", mediaName(block));
  card.style.setProperty("--media-background", block.backgroundOpacity ?? .88);
}

export function mediaCard(block) {
  const kind = block.type;
  const card = el("div", { className: "media-card", role: "group" });
  updateMediaCard(card, block);
  const player = el(kind, { src: mediaSource(block.src), preload: "metadata", playsinline: "" });
  const play = el("button", { type: "button", "aria-label": "Play", title: "Play", text: "▶" });
  const stop = el("button", { type: "button", "aria-label": "Stop", title: "Stop", text: "■" });
  const progress = el("input", { type: "range", min: 0, max: 0, step: .01, value: 0, "aria-label": "Playback position" });
  const volume = el("input", { type: "range", min: 0, max: 1, step: .01, value: 1, "aria-label": "Volume", title: "Volume" });
  const clock = el("span", { className: "media-time", text: "0:00 / 0:00" });
  const status = el("span", { className: "media-status", role: "status", hidden: "" });
  const controls = el("div", { className: "media-controls" }, [
    play, stop, progress, clock, el("label", { className: "media-volume" }, [el("span", { text: "♪", "aria-hidden": "true" }), volume]), status,
  ]);
  card.append(player, controls);

  function syncTime() {
    const duration = Number.isFinite(player.duration) ? player.duration : 0;
    progress.disabled = !duration;
    progress.max = duration;
    progress.value = player.currentTime;
    const label = time(player.currentTime) + " / " + time(duration);
    clock.textContent = label;
    progress.setAttribute("aria-valuetext", label);
  }
  function syncPlay() {
    const playing = !player.paused && !player.ended;
    const label = playing ? "Pause" : "Play";
    play.textContent = playing ? "❚❚" : "▶";
    play.setAttribute("aria-label", label);
    play.title = label;
  }
  function showError() {
    status.textContent = "Could not play this file. If you just uploaded it, try again after GitHub Pages publishes.";
    status.hidden = false;
  }

  play.addEventListener("click", () => {
    if (!player.paused) {
      player.pause();
      return;
    }
    status.hidden = true;
    if (player.error) player.load();
    player.play().catch(error => {
      if (error.name !== "AbortError") showError();
    });
  });
  stop.addEventListener("click", () => {
    player.pause();
    if (player.readyState > 0) player.currentTime = 0;
    syncTime();
  });
  progress.addEventListener("input", () => { player.currentTime = Number(progress.value); });
  volume.addEventListener("input", () => { player.volume = Number(volume.value); });
  for (const event of ["loadedmetadata", "timeupdate", "durationchange"]) player.addEventListener(event, syncTime);
  for (const event of ["play", "pause", "ended"]) player.addEventListener(event, syncPlay);
  player.addEventListener("error", showError);
  syncTime();
  return card;
}