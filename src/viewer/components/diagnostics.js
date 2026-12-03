import { byId, button, choice, el } from "./dom.js";
import { cardEvidence } from "./inspector.js";
import { refKey } from "../model/document.js";

export function renderDiagnostics(state) {
  const model = state.model;
  byId("diagnostics-count").textContent = String((model?.issues.length ?? 0) + (model?.limits.length ?? 0));
  const list = byId("diagnostic-list");
  if (!model) { list.replaceChildren(el("p", "", "열린 데이터 없음")); return; }
  const fragment = document.createDocumentFragment();
  if (model.kind === "wem.analysis") {
    const norm = model.input.normalization;
    fragment.append(el("p", "", "정규화 규칙 " + norm.rulesVersion + " · " + norm.generatedAt),
      el("p", "", JSON.stringify(norm.options)));
    for (const source of model.input.sourceRuns.slice(0, state.diagnosticLimit)) {
      fragment.append(el("p", "", `입력 SHA-256 · ${source.runId} · ${source.inputSha256s.join(", ")}`));
    }
  }
  for (const run of model.runs.slice(0, state.diagnosticLimit)) fragment.append(el("p", "", `${run.id} · ${run.mode} · ${run.startedAt} → ${run.endedAt ?? "실행 중"} · ${run.stopReason ?? "종료 사유 미확인"}`));
  const issues = [...model.issues, ...model.limits];
  if (!issues.length) fragment.append(el("p", "", "기록된 오류 또는 제한 없음"));
  for (const item of issues.slice(0, state.diagnosticLimit)) {
    const row = el("div", "diagnostic-item");
    row.append(el("p", "", [item.runId, item.code, item.message].filter(value => value != null).join(" · ")));
    if (item.url) row.append(el("p", "full-url", item.url));
    for (const rawId of new Set([item.entityId, item.resourceId, item.contextPageId])) {
      const node = rawId && model.nodeForSource.get(refKey(item.runId, rawId));
      if (node) row.append(choice("node", node.id, node.label, "list-more"));
    }
    fragment.append(row);
  }
  if (Math.max(issues.length, model.runs.length) > state.diagnosticLimit) fragment.append(button("진단 항목 더 보기", "more-diagnostics", "list-more"));
  if (state.showEvidenceIndex) {
    const section = el("section", "evidence-index");
    section.append(el("h3", "", "전체 근거 · " + model.evidence.size));
    let count = 0;
    for (const record of model.evidence.values()) {
      if (count >= state.diagnosticLimit) break;
      section.append(cardEvidence(record, model, false)); count++;
    }
    if (count < model.evidence.size) section.append(button("근거 더 보기", "more-diagnostics", "list-more"));
    fragment.append(section);
  }
  list.replaceChildren(fragment);
}
