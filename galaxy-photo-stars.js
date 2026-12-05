const starMapUrl = new URL("./assets/galaxy-original-stars.json?v=20261205.6", import.meta.url);
const phaseCount = 40;
const paintInterval = 1000 / 24;
const coverPositionY = .52;

export function createPhotoStarlight(canvas) {
  const ctx = canvas?.getContext("2d");
  if (!ctx) return () => {};

  let map;
  let requested = false;
  let width = 0;
  let height = 0;
  let groups = [];
  let lastPaint = -Infinity;

  function resize(nextWidth, nextHeight) {
    width = nextWidth;
    height = nextHeight;
    const scale = Math.max(width / map.width, height / map.height);
    // Match the original photo's object-fit: cover and center 52% position.
    const originX = (width - map.width * scale) / 2;
    const originY = (height - map.height * scale) * coverPositionY;
    const density = Math.min(devicePixelRatio || 1, 1.75, Math.sqrt(3_200_000 / (width * height)));
    canvas.width = Math.max(1, Math.round(width * density));
    canvas.height = Math.max(1, Math.round(height * density));
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);

    groups = Array.from({ length: phaseCount }, (_, i) => ({
      path: new Path2D(),
      period: 5600 + (i * 2893) % 8100,
      phase: i * 2.399963,
    }));
    for (let i = 0; i < map.stars.length; i += 3) {
      const x = map.stars[i];
      const y = map.stars[i + 1];
      const size = map.stars[i + 2];
      const left = originX + (x + .5) * scale;
      const top = originY + (y + .5) * scale;
      const radius = Math.min(3.1, Math.max(.38, size * scale / 16));
      if (left + radius < 0 || top + radius < 0 || left - radius > width || top - radius > height) continue;
      const hash = Math.imul(x, 73856093) ^ Math.imul(y, 19349663);
      const { path } = groups[((hash ^ (hash >>> 16)) >>> 0) % groups.length];
      path.moveTo(left + radius, top);
      path.arc(left, top, radius, 0, Math.PI * 2);
    }
  }

  return function paint(now) {
    if (!requested) {
      requested = true;
      fetch(starMapUrl)
        .then(response => response.ok ? response.json() : null)
        .then(result => {
          if (result?.width > 0 && result.height > 0 && Array.isArray(result.stars) && result.stars.length % 3 === 0) map = result;
        }).catch(() => {});
    }
    if (!map || now - lastPaint < paintInterval) return;
    const nextWidth = canvas.clientWidth;
    const nextHeight = canvas.clientHeight;
    if (!nextWidth || !nextHeight) return;
    if (nextWidth !== width || nextHeight !== height) resize(nextWidth, nextHeight);

    ctx.clearRect(0, 0, width, height);
    for (const { path, period, phase } of groups) {
      const light = Math.sin(now / period * Math.PI * 2 + phase);
      ctx.fillStyle = light >= 0 ? "#dddfff" : "#06040e";
      ctx.globalAlpha = Math.abs(light) * (light >= 0 ? .20 : .34);
      ctx.fill(path);
    }
    lastPaint = now;
  };
}
