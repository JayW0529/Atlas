export function addGalaxyStars(container, { count = 44, fieldClass = "galaxy-starfield" } = {}) {
  const field = document.createElement("div");
  field.className = fieldClass;
  field.setAttribute("aria-hidden", "true");
  let seed = 473;
  function next() {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0;
    return (seed >>> 0) / 4294967296;
  }
  for (let index = 0; index < count; index++) {
    const star = document.createElement("span");
    const period = 4 + next() * 10;
    star.style.setProperty("--x", (3 + next() * 94).toFixed(2) + "%");
    star.style.setProperty("--y", (3 + next() * 94).toFixed(2) + "%");
    star.style.setProperty("--star-size", (.9 + next() * 1.7).toFixed(2) + "px");
    star.style.setProperty("--star-ink", ["#d9d0ff", "#c3e1ff", "#ffd9f3", "#f9f7ff"][index % 4]);
    star.style.setProperty("--star-period", period.toFixed(2) + "s");
    star.style.setProperty("--star-delay", (-next() * period).toFixed(2) + "s");
    field.append(star);
  }
  container.append(field);
}