export const byId = id => document.getElementById(id);

export function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

export function svg(tag, attrs = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

const icons = {
  graph: "M4 5l6 6m2 1 7-6m-8 8 6 5M3 3h4v4H3zM9 10h5v5H9zM18 3h4v4h-4zM16 17h4v4h-4z",
  table: "M3 4h18v16H3zM3 9h18M9 9v11M3 14h18",
  map: "M3 4h6v5H3zM15 14h6v5h-6zM4 14h6v5H4zM6 9v3h12v2M7 12v2",
  layers: "m2 7 10-5 10 5-10 5zm1 5 9 4 9-4m-18 5 9 4 9-4",
  inspector: "M3 4h18v16H3zM14 4v16m3-11h2m-2 4h2",
  folder: "M3 6h6l2 2h9v3M2.5 10.5h20L20 19H4z",
  export: "M12 3v11m-4-4 4 4 4-4M4 15v5h16v-5",
  search: "M16.2 10a6.3 6.3 0 1 1-12.6 0 6.3 6.3 0 0 1 12.6 0zm-.9 4.9 5.4 5.5",
  reset: "M5 9a7.5 7.5 0 1 1 0 7M4 4v6h6",
  fit: "M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5",
  minus: "M5 12h14", plus: "M5 12h14m-7-7v14",
  file: "M5 3h9l5 5v13H5zM14 3v6h5m-11 4h8m-8 4h6",
  dotfile: "M4 3h12l4 4v13H4zM8 11h2m3 0h3m-8 4h5",
  arrow: "M4 12h15m-5-5 5 5-5 5",
  close: "M6 6l12 12M18 6 6 18", copy: "M8 8h12v13H8zM16 8V3H3v14h5",
  expand: "M7 10l5 5 5-5", filter: "M3 6h18M6 12h12m-9 6h6",
  shield: "m12 2 8 4v5c0 6-3 8-8 11-5-3-8-5-8-11V6zm-3 10 2 2 4-5",
  message: "M3 4h18v13H8l-5 4zM7 9h10m-10 4h6",
  focus: "M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5M9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0",
  code: "m8 6-6 6 6 6m8-12 6 6-6 6m-5 2 3-16"
};

export function icon(name, size = 16) {
  const node = svg("svg", { viewBox: "0 0 24 24", width: size, height: size, "aria-hidden": true, class: "icon" });
  node.append(svg("path", { d: icons[name], fill: "none", stroke: "currentColor", "stroke-width": 1.55,
    "stroke-linecap": "round", "stroke-linejoin": "round" }));
  return node;
}

export function button(text, action, cls = "") {
  const btn = el("button", cls, text);
  btn.type = "button";
  if (action) btn.dataset.action = action;
  return btn;
}

export function choice(kind, id, text, cls = "") {
  const btn = button(text, "", cls);
  btn.dataset.select = kind;
  btn.dataset.id = id;
  return btn;
}

export function pair(label, value) {
  const row = el("div", "pair");
  row.append(el("dt", "", label), el("dd", "", value ?? "미확인"));
  return row;
}

export function configureSelect(select, options, value = "") {
  const nodes = options.map(([key, text]) => {
    const option = el("option", "", text);
    option.value = key;
    return option;
  });
  select.replaceChildren(...nodes);
  select.value = value;
}
