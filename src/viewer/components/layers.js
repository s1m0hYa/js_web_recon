import { byId, button, choice, configureSelect, el, icon } from "./dom.js";
import { NODE_TYPES, RELATIONS } from "../model/kinds.js";

function checkboxes(host, entries, category, counts) {
  const fragment = document.createDocumentFragment();
  for (const [key, name] of entries) {
    const label = el("label", "filter-line");
    const input = el("input"); input.type = "checkbox"; input.setAttribute("aria-label", name);
    const mark = el("i", category ? "rel-mark" : "type-mark");
    if (category) { input.dataset.relationClass = key; mark.dataset.class = key; }
    else { input.dataset.nodeType = key; mark.dataset.type = key; }
    label.append(input, mark, el("span", "", name), el("span", "count", String(counts.get(key) ?? 0)));
    fragment.append(label);
  }
  host.replaceChildren(fragment);
}

function frequencies(items, key) {
  const counts = new Map();
  for (const item of items) counts.set(item[key], (counts.get(item[key]) ?? 0) + 1);
  return counts;
}

function addSelect(host, name, label, entries) {
  const wrap = el("label", "select-line", label);
  const select = el("select"); select.id = name + "-filter"; select.dataset.filter = name;
  configureSelect(select, [["", "전체"], ...entries]); wrap.append(select); host.append(wrap);
}

export function initializeLayers(state) {
  const model = state.model;
  const nodes = model?.nodes ?? [], edges = model?.edges ?? [];
  checkboxes(byId("node-filters"), Object.entries(NODE_TYPES).filter(([key]) => key !== "group").map(([id, value]) => [id, value.label]), false, frequencies(nodes, "type"));
  checkboxes(byId("relation-filters"), Object.entries(RELATIONS), true, frequencies(edges, "category"));
  const selects = byId("selectors"); selects.replaceChildren();
  const choices = values => [...new Set(values)].sort().map(value => [value, value]);
  addSelect(selects, "origin", "Origin", choices(nodes.flatMap(node => [...node.origins])));
  addSelect(selects, "relation", "관계 이름", choices(edges.map(edge => edge.type)));
  addSelect(selects, "actor", "Actor", choices(edges.map(edge => edge.actor)));
  addSelect(selects, "observation", "앱 호출 관측", [["observed", "관측된 앱 호출"], ["other", "그 밖의 관계"]]);
  const methods = new Set();
  for (const { item } of model?.evidence.values() ?? []) methods.add(item.method ?? "unknown");
  addSelect(selects, "method", "Method", choices(methods));
  addSelect(selects, "status", "Status", ["1xx","2xx","3xx","4xx","5xx","unknown"].map(value => [value, value]));
  for (const [key, label, values] of [["nodeBudget", "최대 표시 노드", [18,36,72,120]], ["edgeBudget", "최대 표시 간선", [40,80,160,240]]]) {
    const wrap = el("label", "select-line", label), select = el("select");
    select.dataset.budget = key; select.id = key === "nodeBudget" ? "node-budget" : "edge-budget";
    configureSelect(select, values.map(value => [String(value), String(value)]), String(state[key]));
    wrap.append(select); selects.append(wrap);
  }
  const runSelect = byId("run-filter");
  configureSelect(runSelect, model ? [["", `전체 실행 (${model.runs.length})`], ...model.runs.map(run => [run.id, run.id])] : [["", "—"]]);
  runSelect.disabled = !model;
  byId("group-fold").open = Boolean(model?.groups.length);
  byId("page-fold").open = false;
  for (const control of byId("layers").querySelectorAll("input,select,button")) control.disabled = !model;
}

export function syncLayers(state) {
  const { model, filters } = state;
  for (const input of document.querySelectorAll("[data-node-type]")) input.checked = filters.nodeTypes.has(input.dataset.nodeType);
  for (const input of document.querySelectorAll("[data-relation-class]")) input.checked = filters.categories.has(input.dataset.relationClass);
  for (const select of document.querySelectorAll("[data-filter]")) select.value = filters[select.dataset.filter];
  byId("run-filter").value = filters.run;
  const groups = model?.groups ?? [];
  byId("group-count").textContent = String(groups.length);
  const groupList = groups.slice(0, state.sideLimit).map(group => {
    const folded = state.collapsed.has(group.id), btn = button("", "toggle-group", "side-item group-toggle");
    btn.dataset.groupId = group.id; btn.dataset.id = group.id; btn.setAttribute("aria-expanded", String(!folded));
    btn.title = (folded ? "펼치기 · " : "접기 · ") + group.label;
    btn.setAttribute("aria-label", btn.title);
    btn.append(icon(folded ? "plus" : "minus", 13), el("span", "", (group.candidate ? "후보 · " : "") + group.label + " (" + group.memberIds.length + ")"));
    return btn;
  });
  if (groups.length > state.sideLimit) groupList.push(button("그룹 더 보기", "more-side", "list-more"));
  byId("groups").replaceChildren(...(groupList.length ? groupList : [el("p", "side-empty", "표시 그룹 없음")]));
  const pages = model?.nodes.filter(node => node.type === "page") ?? [];
  byId("page-count").textContent = String(pages.length);
  const pageList = pages.slice(0, state.sideLimit).map(node => {
    const btn = choice("node", node.id, "", "side-item");
    btn.append(icon("file", 13), el("span", "", node.short)); btn.title = node.label;
    return btn;
  });
  if (pages.length > state.sideLimit) pageList.push(button("페이지 더 보기", "more-side", "list-more"));
  byId("pages").replaceChildren(...(pageList.length ? pageList : [el("p", "side-empty", "페이지 없음")]));
}
