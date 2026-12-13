import { decorativeSvg, svgElement } from "./element";

export function createLoader(size: 12 | 16 = 16): SVGSVGElement {
  const svg = svgElement("svg");
  svg.setAttribute("class", "loader");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  decorativeSvg(svg, "0 0 20 20");
  const group = svgElement("g");
  group.setAttribute("class", "loader-group");
  for (const name of ["a", "b", "c", "d"]) {
    const rect = svgElement("rect");
    for (const [key, value] of Object.entries({ class: `loader-${name}`, x: "1", y: "1", width: "8", height: "8", rx: "1", fill: "currentColor" })) rect.setAttribute(key, value);
    group.append(rect);
  }
  svg.append(group);
  return svg;
}
