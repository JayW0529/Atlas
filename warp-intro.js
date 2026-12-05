const flightTime = 1500;
export const introDuration = 2500;

const tones = ["202,224,255", "148,202,255", "190,162,255", "236,215,255", "252,208,166"];
const clamp = value => Math.max(0, Math.min(1, value));

function starField() {
  let seed = 164624;
  const random = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return Array.from({ length: 365 }, () => {
    const angle = random() * Math.PI * 2;
    return {
      x: Math.cos(angle), y: Math.sin(angle),
      radius: .018 + random() ** 1.65 * .77,
      depth: random(), speed: .76 + random() * .48,
      width: .45 + random() ** 2 * 1.8,
      light: .22 + random() * .78, tone: tones[Math.floor(random() * tones.length)],
    };
  });
}

function drawFlight(ctx, width, height, stars, progress, arrival) {
  const zoom = progress ** 2.55;
  const { offset, reverse, trailOpacity, streakScale, skyOpacity } = arrival;
  const travel = .13 * progress + 1.58 * progress ** 3 + .15 * progress ** 10 + offset;
  const x = width * .5 + width * .011 * Math.sin(progress * Math.PI * 2) * (1 - progress);
  const y = height * .5;
  const extent = Math.hypot(width, height) / 2;

  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, width, height);
  ctx.globalAlpha = skyOpacity;
  const sky = ctx.createRadialGradient(x, y, 0, x, y, extent);
  sky.addColorStop(0, zoom > .65 ? "#181537" : "#111230");
  sky.addColorStop(.28, "#13102b");
  sky.addColorStop(.65, "#0b0a21");
  sky.addColorStop(1, "#03040d");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = 1;
  for (const star of stars) {
    const position = star.depth - travel * star.speed;
    const depth = position - Math.floor(position);
    const horizon = extent * star.radius;
    const near = depth + .12;
    const head = horizon / near;
    const tail = horizon / (near + .004 + (progress * .018 + zoom * .33) * streakScale);
    if (tail > extent * 1.13) continue;
    const clearCenter = clamp((tail - height * .19) / (height * .22));
    const edgeFade = skyOpacity + (1 - skyOpacity) * clearCenter;
    const opacity = trailOpacity * edgeFade * Math.min((1 - depth) * 7, 1) * Math.min(depth * 18, 1) *
      star.light * (.49 + .42 * zoom);
    if (opacity < .014) continue;
    const leadX = x + star.x * head;
    const leadY = y + star.y * head;
    const trailX = x + star.x * tail;
    const trailY = y + star.y * tail;
    const lineWidth = star.width * (.48 + zoom * .94) * Math.min(1.9, .42 / near);
    if (head - tail < 1.5) {
      ctx.fillStyle = "rgba(" + star.tone + "," + opacity + ")";
      ctx.fillRect(leadX, leadY, Math.max(1, lineWidth), Math.max(1, lineWidth));
      continue;
    }
    const light = ctx.createLinearGradient(trailX, trailY, leadX, leadY);
    light.addColorStop(0, "rgba(" + star.tone + "," + opacity * reverse + ")");
    light.addColorStop(.64, "rgba(" + star.tone + "," + opacity * .31 + ")");
    light.addColorStop(1, "rgba(" + star.tone + "," + opacity * (1 - reverse) + ")");
    ctx.strokeStyle = light;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(trailX, trailY);
    ctx.lineTo(leadX, leadY);
    ctx.stroke();
  }

  ctx.globalAlpha = skyOpacity;
  const bloom = ctx.createRadialGradient(x, y, 0, x, y, extent * (.15 + .22 * zoom));
  bloom.addColorStop(0, "rgba(158,174,255," + (.10 + .35 * zoom) + ")");
  bloom.addColorStop(.23, "rgba(121,106,255," + (.05 + .13 * zoom) + ")");
  bloom.addColorStop(1, "rgba(108,80,245,0)");
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, width, height);

  if (progress > .78) {
    const flare = ctx.createLinearGradient(x - extent * .58, y, x + extent * .58, y);
    flare.addColorStop(0, "rgba(149,157,255,0)");
    flare.addColorStop(.44, "rgba(156,154,251,.15)");
    flare.addColorStop(.5, "rgba(225,232,255,.82)");
    flare.addColorStop(.56, "rgba(156,154,251,.15)");
    flare.addColorStop(1, "rgba(149,157,255,0)");
    ctx.globalAlpha = skyOpacity * clamp((progress - .78) / .22) ** 2;
    ctx.fillStyle = flare;
    ctx.fillRect(x - extent * .58, y - 1, extent * 1.16, 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}

export function createWarpIntro() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;

  canvas.className = "warp-intro";
  canvas.setAttribute("aria-hidden", "true");
  document.body.classList.add("warp-playing");
  document.body.append(canvas);
  const stars = starField();

  function draw(elapsed) {
    const width = innerWidth;
    const height = innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    const closest = 1780;
    const approach = clamp((elapsed - flightTime) / (closest - flightTime));
    const towardStar = Math.sin(approach * Math.PI / 2);

    const returnProgress = clamp((elapsed - closest) / (introDuration - closest));
    const phase = 4.30 * returnProgress;
    const damping = 1.65;
    const spring = Math.exp(-damping * phase) * (Math.cos(phase) + damping * Math.sin(phase));
    const settle = clamp((returnProgress - .78) / .22);
    const zoom = towardStar * spring * (1 - settle ** 2 * (3 - 2 * settle));

    const reveal = clamp((elapsed - 1490) / 100);
    const reverse = clamp((elapsed - closest) / 60);
    const skyOpacity = (1 - reveal) ** 1.35;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawFlight(context, width, height, stars, clamp(elapsed / flightTime), {
      offset: .22 * towardStar - .62 * (1 - spring) - .12 * returnProgress,
      reverse,
      trailOpacity: (1 - .36 * approach) * (1 - returnProgress) ** .86,
      streakScale: 1 - .55 * towardStar + .26 * reverse,
      skyOpacity,
    });

    const press = clamp((elapsed - (closest - 115)) / 115);
    const relax = clamp((elapsed - closest) / 174);
    const compression = (1 - Math.cos(press * Math.PI)) * (1 + Math.cos(relax * Math.PI)) / 4;
    const scale = 1 + 1.7 * zoom;
    const scaleX = scale * (1 - .036 * compression);
    const scaleY = scale * (1 + .048 * compression);
    document.body.style.setProperty("--warp-scale", scaleX + " " + scaleY);
    document.body.style.setProperty("--warp-sky-scale", String(1 + .42 * zoom));
  }

  function finish() {
    canvas.remove();
    document.body.classList.remove("warp-playing");
    document.body.style.removeProperty('--warp-scale');
    document.body.style.removeProperty('--warp-sky-scale');
  }

  return { draw, finish };
}

export function playWarpIntro() {
  const root = document.documentElement;
  const cover = getComputedStyle(root, "::after");
  const timedOut = cover.animationName === "warp-startup-timeout" && cover.visibility === "hidden";
  const skipIntro = timedOut || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const intro = skipIntro ? null : createWarpIntro();
  intro?.draw(0);
  root.classList.add("warp-ready");
  if (!intro) return;

  const started = performance.now();
  function frame(now) {
    const elapsed = now - started;
    if (elapsed >= introDuration) {
      intro.finish();
      return;
    }
    intro.draw(elapsed);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
