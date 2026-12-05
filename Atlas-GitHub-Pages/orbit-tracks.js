const svgNamespace = "http://www.w3.org/2000/svg";

function ellipse(rx, ry) {
  const track = document.createElementNS(svgNamespace, "ellipse");
  track.setAttribute("rx", rx);
  track.setAttribute("ry", ry);
  track.setAttribute("class", "orbit-track occupied-track");
  return track;
}

export function drawOrbitTracks(svg, size, geometry, orbits) {
  svg.setAttribute("viewBox", "0 0 " + size.width + " " + size.height);
  const main = document.createElementNS(svgNamespace, "g");
  main.setAttribute("transform", "translate(" + size.width / 2 + " " + size.height / 2 + ")");
  const occupied = new Set(orbits.filter(orbit => orbit.page).map(orbit => orbit.distance));
  for (const distance of occupied) {
    main.append(ellipse(distance * geometry.x, distance * geometry.y));
  }
  svg.replaceChildren(main);
}
