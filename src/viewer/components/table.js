import { byId, choice, el } from "./dom.js";
import { NODE_TYPES, RELATIONS } from "../model/kinds.js";
import { matchesSelection } from "../state/workspace.js";

export const PAGE_SIZE = 25;

export function tableItems(filtered, kind) {
  return kind === "node" ? filtered.nodes : filtered.edges;
}

export function renderTable(state, filtered) {
  const { tableKind, model } = state;
  const items = tableItems(filtered, tableKind);
  const isNode = tableKind === "node";
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  state.tablePage = Math.max(0, Math.min(pages - 1, state.tablePage));
  const start = state.tablePage * PAGE_SIZE;
  const tab = byId("results-table");
  const header = el("tr");
  for (const text of isNode ? ["URL / 항목", "유형", "Method", "앱 관측", "근거", "출처"] : ["관계", "시작 → 도착", "Actor", "Method", "근거", "출처"]) {
    header.append(el("th", "", text));
  }
  tab.tHead.replaceChildren(header);
  const rows = [];
  for (const item of items.slice(start, start + PAGE_SIZE)) {
    const tr = el("tr");
    tr.dataset.rowKind = tableKind; tr.dataset.rowId = item.id;
    tr.dataset.originalId = item.sourceRefs?.[0]?.id ?? item.sourceEdgeRefs?.[0]?.id ?? item.id;
    if (matchesSelection(state, tableKind, item.id)) tr.className = "selected";
    const label = isNode ? item.label : item.type;
    const btn = choice(tableKind, item.id, label, "row-link");
    btn.title = label;
    const first = el("td"); first.append(btn); tr.append(first);
    const evidence = isNode ? [...item.evidence] : item.evidence;
    const methods = [...new Set(evidence.filter(({ item: ev }) => !isNode || ev.actor !== "collector").map(({ item: ev }) => ev.method).filter(Boolean))];
    const evidenceCount = evidence.length;
    const columns = isNode ? [NODE_TYPES[item.type].label, methods.join(", ") || "unknown",
      item.incidents.some(edge => edge.category === "application") ? "관측" : "기록 없음"] :
      [model.nodeById.get(item.sourceId).short + " → " + model.nodeById.get(item.targetId).short,
        RELATIONS[item.category] + " / " + item.actor, methods.join(", ") || "unknown"];
    columns.push(String(evidenceCount), [...item.runs].join(", "));
    for (const value of columns) { const td = el("td", "", value); td.title = value; tr.append(td); }
    rows.push(tr);
  }
  tab.tBodies[0].replaceChildren(...rows);
  byId("page-range").textContent = items.length ? `${start + 1}–${Math.min(start + PAGE_SIZE, items.length)} / ${items.length}` : "0 / 0";
  for (const btn of document.querySelectorAll("[data-table-kind]")) btn.setAttribute("aria-pressed", String(btn.dataset.tableKind === tableKind));
  byId("table-box").querySelector("[data-action=previous]").disabled = !state.tablePage;
  byId("table-box").querySelector("[data-action=next]").disabled = state.tablePage + 1 >= pages;
}
