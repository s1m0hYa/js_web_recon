import { svg } from "../../components/dom.js";
import { NODE_TYPES, clipped, RELATIONS } from "../../model/kinds.js";
import { matchesSelection } from "../../state/workspace.js";
import { edgePath, layoutGraph } from "../layouts/layers.js";

const icons = {
  site: "M-8 0a8 8 0 1 0 16 0 8 8 0 0 0-16 0zm0 0H8M0-8c-4 4-4 12 0 16m0-16c4 4 4 12 0 16",
  page: "M-6-8h8l4 4V8H-6zm8 0v5h4m-9 2h6m-6 4h6",
  script: "m-4-5-4 5 4 5m8-10 4 5-4 5m-5 2 2-14",
  resource: "M-7-6H7V6H-7zm3 4h8m-8 4h4",
  endpoint: "M-7 0h6m2 0 5-5m-5 5 5 5M-8-2h3v4h-3zm13-5h4v4H5zm0 10h4v4H5z",
  unresolved: "M-4-4c0-5 10-5 9 0-.5 3-5 3-5 7m0 3v.5",
  group: "m-9-2 9-5 9 5-9 5zm1 5 8 4 8-4"
};

function shape(type, r, cls) {
  if (type === "site") return svg("circle", { r, class: cls });
  if (type === "unresolved") return svg("polygon", { points: `0,${-r-1} ${r+1},0 0,${r+1} ${-r-1},0`, class: cls });
  if (type === "endpoint" || type === "group") {
    const d = r * 0.52;
    return svg("polygon", { points: `${-d},${-r} ${d},${-r} ${r},0 ${d},${r} ${-d},${r} ${-r},0`, class: cls });
  }
  return svg("rect", { x: -r, y: -r + 2, width: r * 2, height: r * 2 - 4, rx: type === "script" ? 8 : 3, class: cls });
}

function textNode(tag, text, attrs) {
  const n = svg(tag, attrs);
  n.textContent = text;
  return n;
}

function nodeGlyph(node, position, state) {
  const isGroup = node.type === "group";
  const kind = isGroup ? "group" : "node";
  const sel = matchesSelection(state, kind, node.id);
  const g = svg("g", { class: "graph-node" + (sel ? " selected" : ""), "data-type": node.type, role: "button", tabindex: 0,
    ["data-" + (isGroup ? "group-node-id" : "node-id")]: node.id, "data-select": kind, "data-id": node.id,
    "data-original-id": node.sourceRefs?.[0]?.id ?? node.id, "aria-pressed": sel, "aria-label": NODE_TYPES[node.type].label + " " + node.label,
    transform: `translate(${position.x} ${position.y})` });
  g.append(textNode("title", NODE_TYPES[node.type].label + " · " + node.label, {}),
    svg("rect", { x: -53, y: -24, width: 106, height: 72, rx: 7, class: "node-target" }),
    shape(node.type, 24, "node-orbit"), shape(node.type, 18, "node-shape"),
    svg("path", { d: icons[node.type], class: "node-icon" }),
    textNode("text", clipped(node.short, 24), { y: 37, class: "node-label", "text-anchor": "middle" }));
  if (isGroup) g.append(textNode("text", node.visibleMembers + " members", { y: 49, class: "node-type", "text-anchor": "middle" }));
  return g;
}

function edgeGlyph({ edge }, curve, state) {
  const selected = matchesSelection(state, "edge", edge.id);
  const g = svg("g", { class: "graph-edge" + (selected ? " selected" : ""), "data-class": edge.category, "data-relation": edge.type,
    "data-select": "edge", "data-edge-id": edge.id, "data-id": edge.id, "data-original-id": edge.sourceEdgeRefs[0]?.id ?? edge.id,
    role: "button", tabindex: 0, "aria-label": RELATIONS[edge.category] + " " + edge.type, "aria-pressed": selected });
  g.append(textNode("title", edge.type + " · " + RELATIONS[edge.category] + " · 근거 " + edge.evidence.length, {}),
    svg("path", { d: curve.d, class: "edge-hit" }),
    svg("path", { d: curve.d, class: "edge-line", "marker-end": `url(#arr-${edge.category})` }),
    svg("circle", { cx: curve.x, cy: curve.y, r: 8, class: "edge-mid", "data-edge-mid-id": edge.id }));
  const label = svg("g", { transform: `translate(${curve.x} ${curve.y})`, class: "edge-label" });
  const width = edge.type.length * 6.1 + 12;
  label.append(svg("rect", { x: -width / 2, y: -10, width, height: 16, rx: 3 }),
    textNode("text", edge.type, { "text-anchor": "middle", y: 1 }));
  g.append(label);
  return g;
}

export function makeMarkers() {
  const defs = svg("defs");
  for (const name of Object.keys(RELATIONS)) {
    const arrow = svg("marker", { id: "arr-" + name, markerUnits: "userSpaceOnUse", viewBox: "0 0 9 9",
      markerWidth: 8, markerHeight: 8, orient: "auto", refX: 8, refY: 4.5 });
    arrow.append(svg("path", { class: "arrow-" + name, d: "M0 0 9 4.5 0 9 2.5 4.5Z" }));
    defs.append(arrow);
  }
  return defs;
}

export function drawGraph(world, graph, state) {
  const layout = layoutGraph(graph.nodes);
  const pairs = new Map();
  for (const item of graph.edges) {
    const key = JSON.stringify([item.from, item.to].sort());
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key).push(item);
  }
  const fragment = document.createDocumentFragment();
  for (const list of pairs.values()) {
    list.forEach((item, index) => {
      const offset = (index - (list.length - 1) / 2) * 32 * (item.from > item.to ? -1 : 1);
      const curve = edgePath(layout.points.get(item.from), layout.points.get(item.to), offset);
      fragment.append(edgeGlyph(item, curve, state));
    });
  }
  for (const node of graph.nodes) fragment.append(nodeGlyph(node, layout.points.get(node.id), state));
  world.replaceChildren(fragment);
  return layout;
}
