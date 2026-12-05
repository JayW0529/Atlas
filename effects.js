import { viewPoint, viewSize } from "./view-geometry.js";

export function setCursorColor(color) {
  const shape = "M16 2.8c.8 0 1.5.6 2.1 1.7l8.9 18.8c.8 1.7-1 3.5-2.8 2.7l-5.8-2.6a5.8 5.8 0 0 0-4.8 0L7.8 26c-1.8.8-3.6-1-2.8-2.7l8.9-18.8c.6-1.1 1.3-1.7 2.1-1.7Z";
  const pointer = '<svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 34 34">' +
    '<defs><linearGradient id="violet" gradientUnits="userSpaceOnUse" x1="16" y1="26" x2="16" y2="4">' +
    '<stop stop-color="#03020b"/><stop offset=".38" stop-color="#231440"/><stop offset=".75" stop-color="#7853b7"/>' +
    '<stop offset="1" stop-color="' + color + '"/></linearGradient><clipPath id="shape"><path d="' + shape + '"/></clipPath></defs>' +
    '<g transform="translate(4 3) rotate(-45) translate(-16 -3)">' +
    '<path d="' + shape + '" fill="url(#violet)" stroke="#a68acb" stroke-width=".95" stroke-linejoin="round"/>' +
    '<g clip-path="url(#shape)"><path d="M16 11.6l.52 1.4 1.4.52-1.4.52-.52 1.4-.52-1.4-1.4-.52 1.4-.52Z" fill="#f8edff"/>' +
    '<path d="M16 17.2l.32.84.84.32-.84.32-.32.84-.32-.84-.84-.32.84-.32Z" fill="#d6bcff"/>' +
    '<g fill="#e2cfff"><circle cx="12.2" cy="16.4" r=".56"/><circle cx="19.8" cy="16.4" r=".56"/>' +
    '<circle cx="10.4" cy="22" r=".5"/><circle cx="21.6" cy="22" r=".5"/><circle cx="13.7" cy="20.8" r=".38"/>' +
    '<circle cx="18.3" cy="20.8" r=".38"/><circle cx="14.4" cy="9.7" r=".33"/><circle cx="17.6" cy="9.7" r=".33"/></g></g></g></svg>';
  document.documentElement.style.setProperty("--atlas-cursor", 'url("data:image/svg+xml,' + encodeURIComponent(pointer) + '") 4 3');
}

export function createEffects(deepSky, sky, pointerSky, getSettings, isMoving) {
  const deepContext = deepSky.getContext("2d");
  const context = sky.getContext("2d");
  const pointerContext = pointerSky.getContext("2d");
  const microStars = Array.from({ length: 560 }, (_, index) => ({
    x: Math.random(), y: Math.random(),
    radius: .26 + Math.random() * .48,
    ink: (index % 3 === 0 ? "rgba(184,203,255," : "rgba(236,231,255,") + (.12 + Math.random() * .43) + ")",
  }));
  const stars = Array.from({ length: 245 }, (_, index) => ({
    x: Math.random(), y: Math.random(), phase: Math.random() * 7, glow: Math.random() * .7 + .15,
    radius: index < 25 ? Math.random() * .95 + .80 : Math.random() * .79 + .25,
    hue: index % 3 === 0 ? "206,175,255" : index % 3 === 1 ? "171,204,255" : "240,230,255",
    cross: index < 34,
    drift: .0000007 + Math.random() * .0000048,
    pulse: .001 + Math.random() * .0014,
  }));
  const meteors = [];
  const sparks = [];
  const pointer = { x: 0, y: 0, active: false, previousX: 0, previousY: 0, distance: 0 };
  let width = 1;
  let height = 1;
  let nextMeteor = 850;
  let lastSpark = 0;
  let lastPointerMove = 0;
  let nextIdleSpark = 0;
  let lastSparkCount = 0;
  let lastSkyFrame = -Infinity;
  let lastGlow = "";
  let renderedStill = false;

  function resize() {
    ({ width, height } = viewSize());
    const ratio = Math.min(devicePixelRatio || 1, 2);
    for (const [canvas, ctx] of [[sky, context], [pointerSky, pointerContext]]) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    if (deepContext) {
      const deepRatio = Math.min(ratio, 1.5);
      deepSky.width = Math.round(width * deepRatio);
      deepSky.height = Math.round(height * deepRatio);
      deepContext.setTransform(deepRatio, 0, 0, deepRatio, 0, 0);
      const count = Math.min(microStars.length, Math.max(220, Math.round(width * height / 1800)));
      for (const star of microStars.slice(0, count)) {
        deepContext.fillStyle = star.ink;
        deepContext.beginPath();
        deepContext.arc(star.x * width, star.y * height, star.radius, 0, Math.PI * 2);
        deepContext.fill();
      }
    }
    renderedStill = false;
    lastGlow = "";
  }

  function drawStars(elapsed) {
    context.clearRect(0, 0, width, height);
    for (const star of stars) {
      const pulse = Math.sin(elapsed * star.pulse + star.phase);
      const alpha = star.glow * (.58 + .42 * pulse);
      const x = ((star.x + elapsed * star.drift + 1) % 1) * width;
      const y = ((star.y + elapsed * star.drift * .19 + 1) % 1) * height;
      context.fillStyle = "rgba(" + star.hue + "," + alpha + ")";
      context.beginPath();
      context.arc(x, y, star.radius, 0, Math.PI * 2);
      context.fill();
      if (star.cross) {
        const twinkle = ((1 + pulse) / 2) ** 2;
        cross(context, x, y, 4.4 + star.radius * (1.9 + twinkle), star.hue, alpha * (.28 + .65 * twinkle));
      }
    }
    if (elapsed >= nextMeteor) {
      const direction = Math.random() < .65 ? 1 : -1;
      meteors.push({ x: width * (.16 + Math.random() * .68), y: height * (.08 + Math.random() * .52), start: elapsed, dx: direction * (.36 + Math.random() * .53), dy: .29 + Math.random() * .25 });
      nextMeteor = elapsed + 1900 + Math.random() * 3500;
    }
    for (let index = meteors.length - 1; index >= 0; index--) {
      const meteor = meteors[index];
      const age = elapsed - meteor.start;
      if (age >= 980) {
        meteors.splice(index, 1);
        continue;
      }
      const x = meteor.x + meteor.dx * age;
      const y = meteor.y + meteor.dy * age;
      const tailX = x - meteor.dx * 156;
      const tailY = y - meteor.dy * 156;
      const alpha = Math.sin(Math.PI * age / 980) * .9;
      const trail = context.createLinearGradient(tailX, tailY, x, y);
      trail.addColorStop(0, "rgba(171,137,254,0)");
      trail.addColorStop(1, "rgba(234,221,255," + alpha + ")");
      context.strokeStyle = trail;
      context.lineWidth = 1.65;
      context.beginPath();
      context.moveTo(tailX, tailY);
      context.lineTo(x, y);
      context.stroke();
      context.fillStyle = "rgba(244,231,255," + alpha + ")";
      context.beginPath();
      context.arc(x, y, 1.35, 0, Math.PI * 2);
      context.fill();
    }
  }

  function cross(ctx, x, y, radius, rgb, alpha) {
    ctx.strokeStyle = "rgba(" + rgb + "," + alpha + ")";
    ctx.lineWidth = .85;
    ctx.beginPath();
    ctx.moveTo(x - radius, y);
    ctx.lineTo(x + radius, y);
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x, y + radius);
    ctx.stroke();
  }

  function drawPointer(now) {
    const { intensity } = getSettings();
    if (!intensity) sparks.length = 0;
    if (pointer.active && intensity) {
      if (pointer.distance >= 1.5 && now - lastSpark > 26 / Math.max(.55, intensity)) {
        const count = Math.min(13, Math.ceil(pointer.distance / 8 * intensity));
        for (let index = 0; index < count; index++) {
          const fraction = (index + Math.random()) / count;
          const x = pointer.previousX + (pointer.x - pointer.previousX) * fraction;
          const y = pointer.previousY + (pointer.y - pointer.previousY) * fraction;
          addPointerSpark(x, y, now, intensity, false);
        }
        lastSpark = now;
      } else if (now - lastPointerMove >= 350 && now >= nextIdleSpark) {
        const count = intensity > 2 ? 3 : intensity > 1.2 ? 2 : 1;
        for (let index = 0; index < count; index++) addPointerSpark(pointer.x, pointer.y, now, intensity, true);
        nextIdleSpark = now + 260 + (440 + Math.random() * 150) / Math.max(.45, intensity);
      }
    }
    if (sparks.length > 240) sparks.splice(0, sparks.length - 240);
    const glowKey = pointer.active && intensity ? [pointer.x, pointer.y, intensity].join("/") : "";
    if (glowKey === lastGlow && !sparks.length && !lastSparkCount) return;
    lastGlow = glowKey;
    pointerContext.clearRect(0, 0, width, height);
    if (pointer.active && intensity) {
      const glow = pointerContext.createRadialGradient(pointer.x + 5, pointer.y + 6, 0, pointer.x + 5, pointer.y + 6, 21);
      glow.addColorStop(0, "rgba(236,245,255," + Math.min(.38, intensity * .13) + ")");
      glow.addColorStop(1, "rgba(232,244,255,0)");
      pointerContext.fillStyle = glow;
      pointerContext.fillRect(pointer.x - 16, pointer.y - 15, 42, 42);
      pointer.previousX = pointer.x;
      pointer.previousY = pointer.y;
      pointer.distance = 0;
    }
    for (let index = sparks.length - 1; index >= 0; index--) {
      const spark = sparks[index];
      const t = (now - spark.start) / spark.age;
      if (t > 1) {
        sparks.splice(index, 1);
        continue;
      }
      const age = now - spark.start;
      const x = spark.x + age * spark.dx;
      const y = spark.y + age * spark.dy;
      const alpha = spark.brightness * Math.min(1, t * 16) * (1 - t) ** 1.38;
      pointerContext.fillStyle = "rgba(232,244,255," + alpha * .29 + ")";
      pointerContext.beginPath();
      pointerContext.arc(x, y, spark.size * (1.35 - t * .30), 0, Math.PI * 2);
      pointerContext.fill();
      pointerContext.fillStyle = "rgba(255,255,250," + alpha + ")";
      pointerContext.beginPath();
      pointerContext.arc(x, y, spark.size * (.52 - t * .27), 0, Math.PI * 2);
      pointerContext.fill();
      if (spark.cross) cross(pointerContext, x, y, spark.size * (1.85 - t * .68), "255,255,251", alpha * .85);
    }
    lastSparkCount = sparks.length;
  }

  function addPointerSpark(x, y, now, intensity, idle) {
    const angle = Math.random() * Math.PI * 2;
    const radius = idle ? 8 + Math.random() * (9 + intensity * 3) : Math.random() * (3 + intensity * 2);
    sparks.push({
      x: x + Math.cos(angle) * radius, y: y + Math.sin(angle) * radius,
      dx: Math.cos(angle) * (idle ? .012 : .031), dy: Math.sin(angle) * (idle ? .012 : .031),
      start: now, age: 440 + Math.random() * 520,
      size: (.75 + Math.random() * (idle ? 1.1 : 1.65)) * (.88 + .18 * intensity),
      brightness: Math.min(1, .56 + intensity * .14 + Math.random() * .18),
      cross: Math.random() < (idle ? .76 : .36 + intensity * .09),
    });
  }

  window.addEventListener("atlas-view-change", resize);
  document.addEventListener("pointermove", event => {
    if (event.pointerType !== "mouse") return;
    const { x, y } = viewPoint(event);
    if (!pointer.active) {
      pointer.previousX = x;
      pointer.previousY = y;
    }
    pointer.x = x;
    pointer.y = y;
    pointer.distance = Math.hypot(pointer.x - pointer.previousX, pointer.y - pointer.previousY);
    if (!pointer.active || pointer.distance >= 1) {
      lastPointerMove = performance.now();
      nextIdleSpark = lastPointerMove + 380;
    }
    pointer.active = true;
  });
  const hidePointer = () => { pointer.active = false; };
  document.documentElement.addEventListener("pointerleave", hidePointer);
  window.addEventListener("blur", hidePointer);
  resize();

  return (now, elapsed) => {
    if (context && (isMoving() ? now - lastSkyFrame >= 28 : !renderedStill)) {
      drawStars(elapsed);
      lastSkyFrame = now;
      renderedStill = !isMoving();
    }
    if (pointerContext && isMoving()) drawPointer(now);
    else if ((lastSparkCount || lastGlow) && pointerContext) {
      pointerContext.clearRect(0, 0, width, height);
      sparks.length = 0;
      lastSparkCount = 0;
      lastGlow = "";
    }
  };
}
