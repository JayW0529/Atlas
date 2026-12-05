const starMapUrl = new URL("./assets/galaxy-moving-stars.json?v=20261205.8", import.meta.url);
const phaseCount = 40;
const paintInterval = 1000 / 24;
const coverPositionY = .52;

export function createPhotoStarlight(canvas, baseCanvas) {
  const ctx = canvas?.getContext("2d");
  const base = baseCanvas?.getContext("2d");
  if (!ctx || !base) return () => {};

  const photo = canvas.closest(".galaxy-photo")?.querySelector("img");
  let map;
  let requested = false;
  let width = 0;
  let height = 0;
  let groups = [];
  let lastPaint = -Infinity;
  let previousMotion;

  function resize(nextWidth, nextHeight) {
    width = nextWidth;
    height = nextHeight;
    const scale = Math.max(width / map.width, height / map.height);
    // Match the photograph's object-fit: cover and center 52% position.
    const originX = (width - map.width * scale) / 2;
    const originY = (height - map.height * scale) * coverPositionY;
    const density = Math.min(devicePixelRatio || 1, 1.75, Math.sqrt(3_200_000 / (width * height)));
    canvas.width = baseCanvas.width = Math.max(1, Math.round(width * density));
    canvas.height = baseCanvas.height = Math.max(1, Math.round(height * density));
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    base.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);

    groups = Array.from({ length: phaseCount }, (_, i) => ({
      faint: new Path2D(),
      bright: new Path2D(),
      faintCore: new Path2D(),
      brightCore: new Path2D(),
      period: 5600 + (i * 2893) % 8100,
      phase: i * 2.399963,
    }));
    for (let i = 0; i < map.stars.length; i += 5) {
      const x = map.stars[i];
      const y = map.stars[i + 1];
      const sourceRadius = map.stars[i + 2] / 16;
      const left = originX + (x + .5) * scale;
      const top = originY + (y + .5) * scale;
      const radius = Math.min(3.1, Math.max(.38, sourceRadius * scale));
      const repairRadius = (sourceRadius * 1.68 + .45) * scale;
      if (left + repairRadius < 0 || top + repairRadius < 0 || left - repairRadius > width || top - repairRadius > height) continue;

      // Cover baked-in light with a soft patch sampled from the sky near each star.
      const color = "#" + map.stars[i + 3].toString(16).padStart(6, "0");
      const repair = base.createRadialGradient(left, top, 0, left, top, repairRadius);
      repair.addColorStop(0, color);
      repair.addColorStop(.44, color);
      repair.addColorStop(.75, color + "ae");
      repair.addColorStop(1, color + "00");
      base.fillStyle = repair;
      base.fillRect(left - repairRadius, top - repairRadius, repairRadius * 2, repairRadius * 2);

      const hash = Math.imul(x, 73856093) ^ Math.imul(y, 19349663);
      const group = groups[((hash ^ (hash >>> 16)) >>> 0) % groups.length];
      const hot = map.stars[i + 4] > 60;
      const halo = hot ? group.bright : group.faint;
      const core = hot ? group.brightCore : group.faintCore;
      const coreRadius = radius * .56;
      halo.moveTo(left + radius, top);
      halo.arc(left, top, radius, 0, Math.PI * 2);
      core.moveTo(left + coreRadius, top);
      core.arc(left, top, coreRadius, 0, Math.PI * 2);
    }
  }

  return function paint(now, moving) {
    if (!requested) {
      requested = true;
      fetch(starMapUrl)
        .then(response => response.ok ? response.json() : null)
        .then(result => {
          if (result?.width > 0 && result.height > 0 && Array.isArray(result.stars) && result.stars.length % 5 === 0) map = result;
        }).catch(() => {});
    }
    if (!map || (photo && (!photo.complete || !photo.naturalWidth))) return;
    if (moving && now - lastPaint < paintInterval) return;
    const nextWidth = canvas.clientWidth;
    const nextHeight = canvas.clientHeight;
    if (!nextWidth || !nextHeight) return;
    const resized = nextWidth !== width || nextHeight !== height;
    if (resized) resize(nextWidth, nextHeight);
    if (!moving && !resized && previousMotion === false) return;

    ctx.clearRect(0, 0, width, height);
    for (const { faint, bright, faintCore, brightCore, period, phase } of groups) {
      const cycle = moving ? now / period * Math.PI * 2 : 0;
      const light = (.5 + .5 * Math.sin(cycle + phase)) ** 1.6;
      ctx.fillStyle = "#d3d1ff";
      ctx.globalAlpha = .008 + .085 * light;
      ctx.fill(faint);
      ctx.globalAlpha = .018 + .22 * light;
      ctx.fill(faintCore);
      ctx.fillStyle = "#f7eaff";
      ctx.globalAlpha = .018 + .22 * light;
      ctx.fill(bright);
      ctx.globalAlpha = .03 + .54 * light;
      ctx.fill(brightCore);
    }
    previousMotion = moving;
    lastPaint = now;
  };
}
