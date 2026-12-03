export const NODE_TYPES = {
  site: { label: "Site", code: "OR" },
  page: { label: "Page", code: "PG" },
  script: { label: "Script", code: "JS" },
  resource: { label: "Resource", code: "RS" },
  endpoint: { label: "Endpoint", code: "EP" },
  unresolved: { label: "Unresolved", code: "?" },
  group: { label: "Group", code: "GR" }
};

export const RELATIONS = {
  static: "정적 참조",
  application: "앱 호출 관측",
  collector: "수집기 요청",
  derived: "파생 관계"
};

export const RELATION_TYPES = [
  "links_to", "has_route", "references_script", "imports", "references_endpoint",
  "invokes_request", "collector_fetches"
];

export function relationClass(edge) {
  if (edge.derived) return "derived";
  if (edge.type === "invokes_request") return "application";
  if (edge.type === "collector_fetches") return "collector";
  return "static";
}

export function urlParts(value) {
  try {
    const url = new URL(value);
    if (["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return url;
  } catch {
    // Unresolved expressions and inline resources keep their recorded text.
  }
  return null;
}

export function webLink(value) {
  const url = urlParts(value);
  return url && ["http:", "https:"].includes(url.protocol) ? url : null;
}

export function shortLabel(value, type) {
  const url = urlParts(value);
  if (!url) return value;
  return type === "site" || type === "group" ? url.host : url.pathname + url.search + url.hash;
}

export function clipped(text, max = 30) {
  if (text.length <= max) return text;
  const lead = Math.ceil((max - 1) * 0.58);
  return Array.from(text.slice(0, lead * 2)).slice(0, lead).join("") + "…" +
    Array.from(text.slice(-(max - lead - 1) * 2)).slice(lead - max + 1).join("");
}
