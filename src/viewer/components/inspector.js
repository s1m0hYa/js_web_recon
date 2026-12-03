import { button, byId, choice, el, icon, pair } from "./dom.js";
import { NODE_TYPES, RELATIONS, webLink } from "../model/kinds.js";
import { refKey } from "../model/document.js";

function block(title, children = []) {
  const section = el("section", "inspector-block");
  section.append(el("h3", "", title), ...children);
  return section;
}

function heading(type, title) {
  const top = el("div", "inspect-lead");
  const tag = el("span", "type-tag", NODE_TYPES[type]?.label ?? type);
  tag.dataset.type = type;
  top.append(tag, el("h3", "inspect-title", title));
  return top;
}

function lookup(model, runId, id) {
  if (id === null || id === undefined) return null;
  const source = model.originals.get(refKey(runId, id));
  return source?.item.url ?? source?.item.resolvedUrl ?? source?.item.origin ?? id;
}

function locator(value) {
  if (!value) return "위치 미확인";
  const parts = [];
  if (value.selector != null) parts.push(String(value.selector));
  if (value.line != null) parts.push("L" + value.line + (value.column == null ? "" : " · col " + value.column));
  if (value.offset != null) parts.push("offset " + value.offset);
  return parts.join(" · ") || JSON.stringify(value);
}

export function cardEvidence(record, model, open) {
  const { item, ref } = record;
  const card = el("details", "evidence-card");
  card.dataset.evidenceId = ref.id;
  card.dataset.runId = ref.runId;
  card.open = open;
  const summary = el("summary");
  summary.append(el("b", "", item.kind), el("span", "", item.rule), el("small", "", item.confidence));
  const content = el("div", "evidence-body");
  const dl = el("dl", "pairs");
  dl.append(pair("근거 ID", ref.id), pair("실행", ref.runId), pair("actor", item.actor),
    pair("문서", lookup(model, ref.runId, item.contextPageId)),
    pair("자료", lookup(model, ref.runId, item.resourceId)), pair("위치", locator(item.locator)));
  if (item.method != null || item.kind === "runtime" || item.kind === "collector") dl.append(pair("method", item.method ?? "unknown"));
  if (item.phase || item.kind === "timing" || Object.hasOwn(item, "status")) dl.append(pair("단계", item.phase), pair("status", item.status));
  if (item.observedAt) dl.append(pair("관측 시각", item.observedAt));
  content.append(dl);
  if (item.raw != null) content.append(el("p", "meta-title", "원문"), el("pre", "raw-text", item.raw));
  if (item.snippet != null) content.append(el("p", "meta-title", "Snippet"), el("pre", "snippet", item.snippet));
  const shown = new Set(["id", "kind", "confidence", "rule", "actor", "contextPageId", "resourceId", "locator",
    "method", "status", "phase", "observedAt", "raw", "snippet"]);
  const extra = Object.fromEntries(Object.entries(item).filter(([key]) => !shown.has(key)));
  if (Object.keys(extra).length) content.append(el("p", "meta-title", "추가 기록"), el("pre", "raw-text", JSON.stringify(extra, null, 2)));
  card.append(summary, content);
  return card;
}

function limited(title, items, limit, render) {
  const content = items.slice(0, limit).map(render);
  if (!items.length) content.push(el("p", "muted", "기록 없음"));
  if (limit < items.length) content.push(button(`더 보기 · ${items.length - limit}`, "more-details", "list-more"));
  return block(title + " · " + items.length, content);
}

function pick(kind, item, label = item.short ?? item.type) {
  const btn = choice(kind, item.id, "", "related-item");
  const mark = el("i", kind === "edge" ? "rel-mark" : "type-mark");
  if (kind === "edge") mark.dataset.class = item.category;
  else mark.dataset.type = item.type;
  btn.append(mark, el("span", "", label), icon("arrow", 12));
  btn.title = item.label ?? item.type;
  btn.dataset.originalId = item.sourceRefs?.[0]?.id ?? item.sourceEdgeRefs?.[0]?.id ?? item.id;
  return btn;
}

function sourceCard({ ref, item }, model, open) {
  const card = el("details", "source-card");
  card.open = open;
  card.append(el("summary", "", ref.runId + " / " + ref.id));
  const dl = el("dl", "pairs");
  const labels = {
    origin: "origin", title: "제목", ip: "IP", kind: "종류", baseUrl: "기준 URL", raw: "원문", resolvedUrl: "해석 URL",
    requestUrl: "요청 URL", template: "표현식", rule: "규칙", reason: "미해결 사유", contextPageId: "문서", acquisition: "획득 방식",
    acquiredAt: "획득 시각", byteLength: "바이트", parseStatus: "파싱", sha256: "SHA-256", url: "URL", resolution: "해석", scope: "범위"
  };
  for (const [key, label] of Object.entries(labels)) {
    if (Object.hasOwn(item, key)) dl.append(pair(label, key === "contextPageId" ? lookup(model, ref.runId, item[key]) : item[key]));
  }
  const extra = Object.fromEntries(Object.entries(item).filter(([key]) => key !== "id" && !Object.hasOwn(labels, key)));
  if (Object.keys(extra).length) dl.append(pair("추가 필드", JSON.stringify(extra, null, 2)));
  card.append(dl);
  return card;
}

function nodeDetail(node, state) {
  const { model, listLimit } = state;
  const lead = heading(node.type, node.short);
  const url = el("p", "full-url", node.label);
  const actions = el("div", "inspect-actions");
  const near = button("이웃 1단계", "neighbors", "outline-btn");
  near.id = "neighbors"; near.prepend(icon("focus", 13));
  const copy = button("복사", "copy", "outline-btn"); copy.prepend(icon("copy", 13));
  actions.append(near, copy);
  if (webLink(node.label)) actions.append(button("URL 열기 ↗", "open-url", "outline-btn"));
  lead.append(url, actions);
  const related = limited("연결 관계", node.incidents, listLimit, edge => pick("edge", edge, edge.type));
  const evidence = limited("발견 근거", [...node.evidence], listLimit, (item, i) => cardEvidence(item, model, i === 0));
  const sources = limited("원본 항목", node.source, listLimit, (record, i) => sourceCard(record, model, i === 0));
  return [lead, related, evidence, sources];
}

function edgeDetail(edge, state) {
  const { model, listLimit } = state;
  const lead = heading("Edge", edge.type);
  const tag = el("div", "legend-line");
  const line = el("i", "rel-mark"); line.dataset.class = edge.category;
  tag.append(line, el("span", "", RELATIONS[edge.category])); lead.append(tag);
  const endpoints = [];
  for (const [label, id] of [["시작", edge.sourceId], ["도착", edge.targetId]]) {
    endpoints.push(el("p", "meta-title", label), pick("node", model.nodeById.get(id), model.nodeById.get(id).label));
  }
  const meta = el("dl", "pairs");
  meta.append(pair("actor", edge.actor), pair("문서 문맥", model.nodeById.get(edge.contextPageId)?.label),
    pair("실행", [...edge.runs].join(", ")), pair("관계 ID", edge.id));
  if (edge.sourceEdgeRefs.length) meta.append(pair("원본 관계", edge.sourceEdgeRefs.map(ref => ref.runId + " / " + ref.id).join("\n")));
  const out = [lead, block("관계", [...endpoints, meta])];
  if (edge.derived) {
    out.push(block("파생 규칙", [el("p", "full-url", edge.derivationRule)]),
      limited("기반 관계", edge.basisEdgeIds, listLimit, id => pick("edge", model.edgeById.get(id))));
  }
  out.push(limited("발견 근거", edge.evidence, listLimit, (record, i) => cardEvidence(record, model, i === 0)));
  return out;
}

function groupDetail(group, state) {
  const { model, listLimit } = state;
  const members = new Set(group.memberIds);
  const internal = model.edges.filter(edge => members.has(edge.sourceId) && members.has(edge.targetId));
  const lead = heading("group", group.label);
  const status = el("p", "muted", (group.candidate ? "후보 그룹 · " : "") + group.rule + " · 멤버 " + members.size);
  const toggle = button(state.collapsed.has(group.id) ? "그룹 펼치기" : "그룹 접기", "toggle-group", "outline-btn");
  toggle.dataset.id = group.id;
  lead.append(status, toggle);
  return [lead, limited("원래 멤버", group.memberIds, listLimit, id => pick("node", model.nodeById.get(id))),
    limited("그룹 내부 관계", internal, listLimit, edge => pick("edge", edge))];
}

export function renderInspector(state) {
  const host = byId("inspector-content");
  const { model, selected } = state;
  host.dataset.selectionKind = selected?.kind ?? "";
  host.dataset.selectionId = selected?.id ?? "";
  byId("clear-selection").disabled = !selected;
  if (!selected || !model) {
    const empty = el("div", "inspector-empty");
    empty.append(icon("focus", 24), el("h3", "", "선택된 항목 없음"), el("p", "", "노드나 관계를 선택하면 원래 문서와 발견 근거가 여기에 표시됩니다."));
    host.replaceChildren(empty);
    return;
  }
  const out = selected.kind === "node" ? nodeDetail(model.nodeById.get(selected.id), state) :
    selected.kind === "edge" ? edgeDetail(model.edgeById.get(selected.id), state) : groupDetail(model.groupById.get(selected.id), state);
  host.replaceChildren(...out);
}
