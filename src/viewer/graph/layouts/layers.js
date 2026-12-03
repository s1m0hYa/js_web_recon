const LAYERS = [["site", "page", "group"], ["script", "resource"], ["endpoint", "unresolved"]];
const rowGap = 93, columnGap = 174;

export function layoutGraph(nodes) {
  const columns = [];
  const maxRows = Math.min(8, Math.max(3, Math.ceil(Math.sqrt(nodes.length * 0.85))));
  for (const layer of LAYERS) {
    const items = nodes.filter(node => layer.includes(node.type));
    items.sort((a, b) => layer.indexOf(a.type) - layer.indexOf(b.type) || a.short.localeCompare(b.short) || a.id.localeCompare(b.id));
    const count = Math.ceil(items.length / maxRows);
    if (!count) continue;
    const height = Math.ceil(items.length / count);
    for (let i = 0; i < items.length; i += height) columns.push(items.slice(i, i + height));
  }
  const height = Math.max(1, ...columns.map(col => col.length)) * rowGap;
  const width = Math.max(1, columns.length) * columnGap;
  const points = new Map();
  columns.forEach((col, index) => {
    col.forEach((node, row) => points.set(node.id, {
      x: (index + 0.5) * columnGap, y: (height - (col.length - 1) * rowGap) / 2 + row * rowGap - 6
    }));
  });
  return { points, width, height };
}

export function edgePath(a, b, offset) {
  if (a === b) {
    const bend = Math.max(36, 44 + Math.abs(offset));
    return { d: `M ${a.x - 13} ${a.y - 15} C ${a.x - bend} ${a.y - bend * 1.65}, ${a.x + bend} ${a.y - bend * 1.65}, ${a.x + 13} ${a.y - 16}`,
      x: a.x, y: a.y - bend * 1.24 };
  }
  const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy);
  const nx = -dy / dist, ny = dx / dist;
  const bend = offset + (Math.abs(dx) < 10 ? 41 : Math.abs(dy) < 8 ? -14 : 9);
  const control = { x: (a.x + b.x) / 2 + nx * bend, y: (a.y + b.y) / 2 + ny * bend };
  const endpoint = (p, padding) => {
    const length = Math.hypot(control.x - p.x, control.y - p.y);
    return [p.x + (control.x - p.x) / length * padding, p.y + (control.y - p.y) / length * padding];
  };
  const [sx, sy] = endpoint(a, 22), [ex, ey] = endpoint(b, 24);
  return { d: `M ${sx} ${sy} Q ${control.x} ${control.y}, ${ex} ${ey}`,
    x: (sx + ex + control.x * 2) / 4, y: (sy + ey + control.y * 2) / 4 };
}
