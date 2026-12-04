import { InputError, download, embeddedText, openFile, readJSON } from "./io/documents.js";
import { buildModel, initialNode } from "./model/document.js";
import { NODE_TYPES, urlParts, webLink } from "./model/kinds.js";
import { filters, workspace } from "./state/workspace.js";
import { byId, button, choice, el, icon } from "./components/dom.js";
import { initializeLayers, syncLayers } from "./components/layers.js";
import { renderInspector } from "./components/inspector.js";
import { PAGE_SIZE, renderTable, tableItems } from "./components/table.js";
import { renderDiagnostics } from "./components/diagnostics.js";
import { filterGraph, visibleGraph } from "./graph/projection/filter.js";
import { drawGraph, makeMarkers } from "./graph/renderers/svg.js";
import { graphCamera } from "./graph/interactions/camera.js";

const state = workspace();
let filtered = { nodes: [], edges: [], searchResults: [] };
let drawing = { nodes: [], edges: [], groups: 0, foldedEdges: 0 };
let ticket = 0, toastTimer;
const search = byId("search"), stage = byId("graph-svg"), world = byId("graph-world");
const camera = graphCamera(stage, world, value => { byId("zoom-level").textContent = value + "%"; });
const labels = { empty: "입력 대기", loading: "읽는 중", ready: "데이터 준비됨", partial: "부분 결과",
  error: "입력 오류", "unsupported-version": "지원하지 않는 형식", "no-match": "일치 항목 없음" };

function toast(message) {
  const host = byId("toast");
  host.textContent = message; host.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { host.hidden = true; }, 2600);
}

function stateCard(title, description, action, label, pictogram = "file") {
  const card = el("div", "empty-card");
  card.append(icon(pictogram, 25), el("h2", "", title), el("p", "", description));
  if (action) card.append(button(label, action, "btn"));
  return card;
}

function updateStatus() {
  const { model, view } = state;
  let key = state.loadState;
  let card;
  if (!model) {
    if (key === "loading") card = stateCard("파일 읽는 중", state.fileName);
    else if (key === "error" || key === "unsupported-version") card = stateCard(labels[key], state.message, "open", "다른 JSON 열기");
    else card = stateCard("관계 그래프 열기", "수집 또는 분석 JSON을 선택하거나 이 창에 끌어놓으세요.", "open", "파일 선택", "graph");
  } else if (!model.nodes.length) {
    key = model.partial ? "partial" : "empty";
    card = stateCard("기록된 노드가 없습니다", model.partial ? "아래에서 오류와 수집 범위를 확인할 수 있습니다." : "이 입력에는 표시할 페이지, 자료, 엔드포인트가 없습니다.", "diagnostics", "실행 기록");
  } else if (!filtered.nodes.length || (view === "table" && !tableItems(filtered, state.tableKind).length)) {
    key = "no-match";
    const emptyMap = view === "map" && !model.mapSourceNodes.size;
    const emptyEdges = view === "table" && state.tableKind === "edge" && !model.edges.length;
    card = stateCard(emptyMap ? "페이지맵 기록 없음" : emptyEdges ? "기록된 관계 없음" : "일치하는 항목 없음",
      emptyMap ? "입력에 기록된 링크와 route만 페이지맵에 표시됩니다." :
      emptyEdges ? "노드 표에서 원래 수집 항목을 볼 수 있습니다." : "검색어와 레이어 또는 상세 필터를 확인하세요.",
      emptyMap || emptyEdges ? "view-graph" : "reset", emptyMap || emptyEdges ? "그래프로 이동" : "필터 초기화", "search");
  }
  const center = byId("center-state");
  center.hidden = !card; center.replaceChildren(...(card ? [card] : []));
  const host = byId("load-state"); host.dataset.state = key;
  host.lastElementChild.textContent = model && key === "empty" ? "빈 수집 결과" : labels[key];
  byId("status-info").textContent = model ?
    (model.kind === "wem.analysis" ? "정규화 규칙 " + model.input.normalization.rulesVersion : "수집기에 기록된 직접 관계") +
    "  ·  " + model.runs.length + " run" + (model.runs.length === 1 ? "" : "s") + (model.partial && key !== "partial" ? "  ·  부분 결과" : "") : "";
}

function summary(model) {
  const controls = [];
  if (model) for (const [key, label, count] of [["node", "노드", model.nodes.length], ["edge", "관계", model.edges.length], ["evidence", "근거", model.evidence.size]]) {
    const btn = button("", "summary"); btn.dataset.summary = key;
    btn.append(el("b", "", String(count)), el("span", "", label)); controls.push(btn);
  }
  byId("summary-links").replaceChildren(...controls);
  let counts = "";
  if (model && state.view === "table") counts = `일치 노드 ${filtered.nodes.length} · 관계 ${filtered.edges.length}`;
  else if (model) {
    const n = drawing.nodes.length - drawing.groups, e = drawing.edges.length;
    counts = `숨김 노드 ${model.nodes.length - n} · 관계 ${model.edges.length - e}`;
    if (drawing.groups) counts += ` · 접힌 그룹 ${drawing.groups}`;
    byId("canvas-counts").textContent = `표시 ${n} 노드 / ${e} 간선`;
    if (drawing.foldedEdges) byId("canvas-counts").title = `그룹 내부 간선 ${drawing.foldedEdges}개 접힘`;
    else byId("canvas-counts").removeAttribute("title");
    byId("canvas-counts").dataset.nodes = String(n); byId("canvas-counts").dataset.edges = String(e);
    const cap = drawing.nodes.length >= state.nodeBudget && filtered.nodes.length > n + drawing.groups ||
      drawing.edges.length >= state.edgeBudget && filtered.edges.length > e;
    if (cap) counts += " · 표시 상한 적용";
  }
  byId("visible-count").textContent = counts;
}

function renderSuggestions() {
  const host = byId("suggestions");
  const items = filtered.searchResults.slice(0, 8);
  if (document.activeElement !== search || !state.filters.query.trim() || !items.length) {
    host.hidden = true; return;
  }
  state.suggestionIndex = Math.min(state.suggestionIndex, items.length - 1);
  const results = items.map((sel, index) => {
    const item = sel.kind === "node" ? state.model.nodeById.get(sel.id) : state.model.edgeById.get(sel.id);
    const btn = choice(sel.kind, sel.id, "", index === state.suggestionIndex ? "chosen" : "");
    btn.dataset.suggestion = String(index); btn.tabIndex = -1;
    btn.append(el("small", "", sel.kind === "node" ? NODE_TYPES[item.type].label : "EDGE"), el("span", "", item.label ?? item.type));
    return btn;
  });
  host.replaceChildren(...results); host.hidden = false;
}

function restoreFocus(previous) {
  if (!previous || previous.isConnected || !previous.dataset) return;
  const attributes = ["nodeId", "edgeId", "groupNodeId", "groupId", "rowId", "summary", "action", "select"];
  const key = attributes.find(name => previous.dataset[name] !== undefined);
  if (!key) return;
  const attr = "data-" + key.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase());
  const match = [...document.querySelectorAll("[" + attr + "]")].find(node =>
    node.dataset[key] === previous.dataset[key] && (!previous.dataset.id || previous.dataset.id === node.dataset.id) && node.getClientRects().length);
  match?.focus({ preventScroll: true });
}

function render({ refit = false, focus = null, jumpPage = false } = {}) {
  const previous = document.activeElement;
  const { model, view } = state;
  filtered = model ? filterGraph(model, state) : { nodes: [], edges: [], searchResults: [] };
  byId("graph-box").hidden = view === "table"; byId("table-box").hidden = view !== "table";
  for (const btn of document.querySelectorAll("[data-view]")) btn.setAttribute("aria-pressed", String(btn.dataset.view === view));
  byId("view-title").textContent = { graph: "관계 그래프", table: "결과 표", map: "페이지맵" }[view];
  const origins = model ? [...new Set(model.runs.filter(run => !state.filters.run || state.filters.run === run.id).map(run => urlParts(run.seedUrl)?.host ?? run.seedUrl))] : [];
  byId("origin-label").textContent = view === "map" && model ? "기록된 링크 · route" : origins.join(" / ");
  byId("origin-label").title = origins.join("\n");
  byId("scope-strip").hidden = !state.neighborhood;
  if (state.neighborhood) {
    byId("scope-description").textContent = `${state.neighborhood.depth}-hop · ${model.nodeById.get(state.neighborhood.id).short}`;
    byId("expand-neighbors").disabled = state.neighborhood.depth >= 3;
  }
  byId("file-name").textContent = state.fileName || "열린 파일 없음";
  byId("format").hidden = !model; byId("format").textContent = model ? model.kind + " " + model.version : "";
  byId("fixture-badge").hidden = !model?.fixture;
  byId("export-json").disabled = !model;
  byId("table-box").querySelector("[data-action=export-view]").disabled = !model;
  byId("canvas-counts").hidden = !model || !filtered.nodes.length;
  byId("zoom-tools").hidden = !model || !filtered.nodes.length;
  if (view === "table") {
    if (jumpPage && state.selected?.kind === state.tableKind) {
      const index = tableItems(filtered, state.tableKind).findIndex(item => item.id === state.selected.id);
      if (index >= 0) state.tablePage = Math.floor(index / PAGE_SIZE);
    }
    renderTable(state, filtered);
  } else {
    drawing = model ? visibleGraph(model, state, filtered) : { nodes: [], edges: [], groups: 0, foldedEdges: 0 };
    const layout = drawGraph(world, drawing, state); camera.update(layout, refit);
    if (focus) {
      const id = focus.kind === "edge" ? model?.edgeById.get(focus.id)?.targetId : focus.id;
      camera.focus(id);
    }
  }
  syncLayers(state); renderInspector(state);
  const selected = state.selected;
  if (selected && ((selected.kind === "node" && !filtered.nodes.some(n => n.id === selected.id)) ||
    (selected.kind === "edge" && !filtered.edges.some(e => e.id === selected.id)))) {
    byId("inspector-content").prepend(button("이 선택의 필터 풀기", "reveal", "clear-btn"));
  }
  summary(model); renderDiagnostics(state); updateStatus(); renderSuggestions(); restoreFocus(previous);
}

function resetState() {
  Object.assign(state, workspace(), { sideLimit: 15, diagnosticLimit: 20, showEvidenceIndex: false });
  search.value = ""; byId("diagnostics").open = false;
  closePanels();
}

async function load(getInput, name, file = null) {
  const current = ++ticket;
  resetState(); state.loadState = "loading"; state.fileName = name;
  initializeLayers(state); render({ refit: true });
  try {
    const input = await getInput();
    if (current !== ticket) return;
    const model = buildModel(input);
    state.model = model; state.inputFile = file; state.loadState = model.partial ? "partial" : "ready";
    const first = initialNode(model);
    if (first) state.selected = { kind: "node", id: first.id };
  } catch (err) {
    if (current !== ticket) return;
    state.loadState = err instanceof InputError ? err.state : "error";
    state.message = err instanceof InputError ? err.message : "파일 구조 또는 자료 참조를 읽을 수 없습니다.";
  }
  initializeLayers(state); render({ refit: true });
}

function loadFile(file) {
  if (file) load(() => openFile(file), file.name, file);
}

function showPanel(name, enabled) {
  const panel = byId(name); panel.classList.toggle("mobile-open", enabled);
  const control = document.querySelector(`[data-action="${name}"][aria-controls]`);
  control?.setAttribute("aria-expanded", String(enabled));
}

function closePanels() {
  showPanel("layers", false); showPanel("inspector", false);
}

function select(kind, id, { focus = false, showInspector = false } = {}) {
  if (!state.model) return;
  if (kind !== "group") {
    const edge = kind === "edge" ? state.model.edgeById.get(id) : null;
    const members = edge ? [edge.sourceId, edge.targetId] : [id];
    for (const group of state.model.groups) if (members.some(member => group.memberIds.includes(member))) state.collapsed.delete(group.id);
    state.tableKind = kind;
  }
  state.selected = { kind, id }; state.listLimit = 10;
  if (showInspector && window.matchMedia("(max-width: 740px)").matches) {
    showPanel("layers", false); showPanel("inspector", true);
  }
  render({ focus: focus ? state.selected : null, jumpPage: true });
  byId("inspector-content").scrollTop = 0;
}

function resetFilters() {
  state.filters = filters(); state.neighborhood = null; state.tablePage = 0;
  search.value = ""; render({ refit: true });
}

function setView(view) {
  state.view = view;
  if (view === "table" && state.selected && state.selected.kind !== "group") state.tableKind = state.selected.kind;
  closePanels(); render({ refit: view !== "table", jumpPage: true });
}

function saveOriginal() {
  const blob = state.inputFile ?? new Blob([JSON.stringify(state.model.input, null, 2) + "\n"], { type: "application/json" });
  download(state.inputFile?.name ?? (state.model.kind === "wem.analysis" ? "analysis.json" : "scan.json"), blob);
  toast("입력 JSON을 저장했습니다.");
}

function saveView() {
  const model = state.model, items = tableItems(filtered, state.tableKind);
  const rows = items.map(item => state.tableKind === "node" ?
    { id: item.id, type: item.type, label: item.label, sourceRefs: item.sourceRefs } :
    { id: item.id, type: item.type, sourceId: item.sourceId, targetId: item.targetId, actor: item.actor,
      derived: item.derived, sourceEdgeRefs: item.sourceEdgeRefs, evidenceRefs: item.evidenceRefs });
  const data = { kind: "wem.view", sourceKind: model.kind, sourceFile: state.fileName, fixture: model.fixture,
    rowKind: state.tableKind, filters: { ...state.filters, categories: [...state.filters.categories], nodeTypes: [...state.filters.nodeTypes] }, rows };
  download("wem-view.json", new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })); toast("표에 일치하는 목록을 저장했습니다.");
}

async function copySelection() {
  const node = state.model.nodeById.get(state.selected.id);
  try {
    await navigator.clipboard.writeText(node.label); toast("주소를 복사했습니다.");
  } catch {
    const field = el("textarea", "copy-fallback"); field.readOnly = true; field.value = node.label;
    field.setAttribute("aria-label", "복사할 주소");
    byId("inspector-content").prepend(field); field.focus(); field.select(); toast("선택된 텍스트를 복사하세요.");
  }
}

function action(name, control) {
  switch (name) {
    case "open": byId("file-input").click(); break;
    case "export": if (state.model) saveOriginal(); break;
    case "export-view": if (state.model) saveView(); break;
    case "reset": resetFilters(); break;
    case "view-graph": setView("graph"); break;
    case "layers": case "inspector": {
      const next = !byId(name).classList.contains("mobile-open"); closePanels(); showPanel(name, next); break;
    }
    case "fit": camera.fit(); break;
    case "zoom-in": camera.zoom(1.25); break;
    case "zoom-out": camera.zoom(0.8); break;
    case "clear-selection": state.selected = null; state.listLimit = 10; render(); break;
    case "neighbors":
      state.neighborhood = { id: state.selected.id, depth: 1 }; state.view = "graph"; closePanels(); render({ refit: true }); break;
    case "expand": state.neighborhood.depth = Math.min(3, state.neighborhood.depth + 1); render({ refit: true }); break;
    case "clear-neighbors": state.neighborhood = null; render({ refit: true }); break;
    case "toggle-group": {
      const id = control.dataset.id;
      if (state.collapsed.has(id)) state.collapsed.delete(id);
      else {
        const members = new Set(state.model.groupById.get(id).memberIds);
        for (const other of state.collapsed) {
          if (state.model.groupById.get(other).memberIds.some(member => members.has(member))) state.collapsed.delete(other);
        }
        state.collapsed.add(id);
      }
      state.selected = { kind: "group", id }; state.listLimit = 10;
      render({ refit: true }); break;
    }
    case "reveal":
      state.filters = filters(); state.neighborhood = null; search.value = "";
      if (state.selected.kind === "edge") state.filters.categories.add(state.model.edgeById.get(state.selected.id).category);
      state.view = "graph"; render({ refit: true, focus: state.selected }); break;
    case "more-details": state.listLimit *= 2; render(); break;
    case "more-side": state.sideLimit *= 2; syncLayers(state); break;
    case "more-diagnostics": state.diagnosticLimit *= 2; renderDiagnostics(state); break;
    case "diagnostics": byId("diagnostics").open = true; break;
    case "summary":
      if (control.dataset.summary === "evidence") {
        state.showEvidenceIndex = true; byId("diagnostics").open = true; renderDiagnostics(state);
        byId("diagnostic-list").querySelector(".evidence-index")?.scrollIntoView({ block: "nearest" });
      } else {
        state.view = "table"; state.tableKind = control.dataset.summary; state.tablePage = 0; render();
      }
      break;
    case "next": state.tablePage++; render(); break;
    case "previous": state.tablePage--; render(); break;
    case "copy": copySelection(); break;
    case "open-url": {
      const parsed = webLink(state.model.nodeById.get(state.selected.id).label);
      if (parsed) window.open(parsed.href, "_blank", "noopener,noreferrer");
      break;
    }
  }
}

document.addEventListener("click", event => {
  const control = event.target.closest("[data-action],[data-view],[data-select],[data-table-kind],tr[data-row-id]");
  if (!control || control.disabled) return;
  if (control.dataset.action) action(control.dataset.action, control);
  else if (control.dataset.view) setView(control.dataset.view);
  else if (control.dataset.tableKind) { state.tableKind = control.dataset.tableKind; state.tablePage = 0; render(); }
  else if (control.dataset.select) {
    const suggested = control.hasAttribute("data-suggestion");
    select(control.dataset.select, control.dataset.id, { focus: suggested || control.classList.contains("side-item"), showInspector: !suggested });
    if (suggested) { byId("suggestions").hidden = true; stage.focus({ preventScroll: true }); }
  } else if (control.dataset.rowId) select(control.dataset.rowKind, control.dataset.rowId, { showInspector: true });
});

byId("file-input").addEventListener("change", event => { loadFile(event.target.files[0]); event.target.value = ""; });
document.addEventListener("change", event => {
  const { target } = event;
  let set, key;
  if (target.dataset.nodeType) { set = state.filters.nodeTypes; key = target.dataset.nodeType; }
  else if (target.dataset.relationClass) { set = state.filters.categories; key = target.dataset.relationClass; }
  if (set) { if (target.checked) set.add(key); else set.delete(key); }
  else if (target.dataset.filter) state.filters[target.dataset.filter] = target.value;
  else if (target.id === "run-filter") {
    state.filters.run = target.value;
    state.neighborhood = null;
    const first = initialNode(state.model, target.value);
    state.selected = first ? { kind: "node", id: first.id } : null;
    state.listLimit = 10;
  }
  else if (target.dataset.budget) state[target.dataset.budget] = Number(target.value);
  else return;
  state.tablePage = 0; render({ refit: true });
});
search.addEventListener("input", () => {
  state.filters.query = search.value; state.tablePage = 0; state.suggestionIndex = 0;
  render({ refit: true });
});
search.addEventListener("focus", renderSuggestions);
search.addEventListener("blur", () => setTimeout(() => { if (!byId("suggestions").contains(document.activeElement)) byId("suggestions").hidden = true; }, 100));
search.addEventListener("keydown", event => {
  const count = Math.min(filtered.searchResults.length, 8);
  if (event.key === "Enter" && count) {
    event.preventDefault();
    const hit = filtered.searchResults[state.suggestionIndex]; select(hit.kind, hit.id, { focus: true });
    byId("suggestions").hidden = true;
    (state.view === "table" ? document.querySelector("#results-table tr.selected button") : stage)?.focus({ preventScroll: true });
  } else if (count && ["ArrowUp", "ArrowDown"].includes(event.key)) {
    event.preventDefault();
    state.suggestionIndex = (state.suggestionIndex + (event.key === "ArrowDown" ? 1 : -1) + count) % count;
    renderSuggestions();
  }
});
document.addEventListener("keydown", event => {
  const editing = event.target.closest("input,select,textarea");
  if (event.key === "/" && !editing && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); search.focus(); }
  else if (event.key === "Escape") {
    if (document.querySelector(".mobile-open")) closePanels();
    else if (state.filters.query) { state.filters.query = ""; search.value = ""; render({ refit: true }); }
    else { state.selected = null; render(); }
  } else if ((event.key === "Enter" || event.key === " ") && event.target.matches("g[data-select]")) {
    event.preventDefault(); select(event.target.dataset.select, event.target.dataset.id, { showInspector: true });
  }
});

let dragDepth = 0;
const fileDrag = event => event.dataTransfer?.types.includes("Files");
window.addEventListener("dragenter", event => { if (fileDrag(event)) { event.preventDefault(); dragDepth++; byId("drop-overlay").hidden = false; } });
window.addEventListener("dragover", event => { if (fileDrag(event)) event.preventDefault(); });
window.addEventListener("dragleave", event => {
  if (fileDrag(event)) { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) byId("drop-overlay").hidden = true; }
});
window.addEventListener("drop", event => {
  if (!fileDrag(event)) return;
  event.preventDefault(); dragDepth = 0; byId("drop-overlay").hidden = true;
  loadFile(event.dataTransfer.files[0]);
});

for (const holder of document.querySelectorAll("[data-icon]")) holder.append(icon(holder.dataset.icon));
stage.prepend(makeMarkers());
resetState(); initializeLayers(state); render({ refit: true });
const embedded = embeddedText();
if (embedded !== null) load(() => readJSON(embedded), "내장 보고서");
