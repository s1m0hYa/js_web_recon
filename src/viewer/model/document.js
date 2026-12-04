import { check, checkEnvelope, InputError, records } from "../io/documents.js";
import { NODE_TYPES, RELATION_TYPES, relationClass, shortLabel, urlParts } from "./kinds.js";

export const refKey = (runId, id) => JSON.stringify([runId, id]);

export function initialNode(model, runId = "") {
  const run = model.runById.get(runId) ?? model.runs[0];
  const seed = run.pages.find(page => page.kind === "document" && page.url === run.seedUrl);
  if (seed) {
    const node = model.nodeForSource.get(refKey(run.id, seed.id));
    if (node) return node;
  }
  const inRun = node => !runId || node.runs.has(runId);
  return model.nodes.find(node => inRun(node) && node.type === "page" &&
    node.source.some(({ item, ref }) => item.kind === "document" && (!runId || ref.runId === runId))) ??
    model.nodes.find(inRun);
}

const keyOf = ref => refKey(ref.runId, ref.id);
const validId = id => typeof id === "string" && id.length > 0;
const actorOK = actor => ["unknown", "application", "collector"].includes(actor);
const entityFields = ["sites", "pages", "resources", "endpoints"];
const targetKinds = { links_to: "page", has_route: "route", imports: "script", references_script: "script",
  references_endpoint: "endpoint", invokes_request: "endpoint" };

function acceptsTarget(type, target) {
  if (type === "collector_fetches") return true;
  const kind = targetKinds[type];
  if (target.field === "endpoints") return (target.item.referenceKind ?? "endpoint") === kind &&
    (kind === "endpoint" || target.item.resolution === "unresolved");
  if (kind === "script") return target.field === "resources" && ["script", "inline"].includes(target.item.kind);
  return (kind === "page" || kind === "route") && target.field === "pages";
}

function indexRun(run, model) {
  check(validId(run?.id) && !model.runById.has(run.id), "실행 ID가 없거나 중복되었습니다.");
  check(typeof run.seedUrl === "string" && ["snapshot", "observe", "crawl"].includes(run.mode) &&
    run.settings && typeof run.settings === "object" && ["browser", "fixture"].includes(run.provenance?.kind) &&
    typeof run.startedAt === "string" && (run.endedAt === null || typeof run.endedAt === "string") &&
    run.coverage?.counts && run.pageMap, "실행의 설정, 출처, 시각, coverage 또는 pageMap을 확인하세요.");
  model.runById.set(run.id, run);
  check(records(run, "urls").every(url => typeof url === "string"), "실행의 URL 목록을 읽을 수 없습니다.");
  const ids = new Set();
  for (const field of [...entityFields, "evidence", "edges"]) {
    for (const item of records(run, field)) {
      check(validId(item?.id) && !ids.has(item.id), `실행 ${run.id}의 로컬 ID가 없거나 중복되었습니다.`);
      ids.add(item.id);
      const ref = { runId: run.id, id: item.id };
      const record = { ref, item, field };
      const index = field === "edges" ? model.sourceEdges : field === "evidence" ? model.evidence : model.originals;
      index.set(keyOf(ref), record);
    }
  }
  for (const page of run.pages) check(model.originals.get(refKey(run.id, page.siteId))?.field === "sites", "페이지의 사이트 참조가 끊어졌습니다.");
  const local = (id, field) => id === null || model.originals.get(refKey(run.id, id))?.field === field;
  for (const resource of run.resources) {
    const refs = resource.sourceMapEvidenceIds === undefined ? [] : resource.sourceMapEvidenceIds;
    check(local(resource.resourceId ?? null, "resources") && local(resource.contextPageId ?? null, "pages") &&
      Array.isArray(refs) && refs.every(id => model.evidence.get(refKey(run.id, id))?.item.resourceId === resource.id),
      "자료의 원래 문서, 소스 또는 소스맵 근거를 찾을 수 없습니다.");
  }
  for (const item of run.endpoints) {
    check(local(item.contextPageId, "pages") && typeof item.raw === "string" &&
      ["endpoint", "script", "page", "route"].includes(item.referenceKind === undefined ? "endpoint" : item.referenceKind) &&
      (item.resolution === "unresolved" ? item.resolvedUrl === null && typeof item.reason === "string" :
        item.resolution === "resolved" && typeof item.resolvedUrl === "string" &&
        (item.referenceKind ?? "endpoint") === "endpoint"), "엔드포인트의 참조 유형, 해석 상태 또는 문서 참조를 확인하세요.");
  }
  for (const item of run.evidence) {
    check(actorOK(item.actor) && local(item.contextPageId, "pages") && local(item.resourceId, "resources") &&
      local(item.sourceMapResourceId ?? null, "resources") &&
      ["dom", "syntax", "string", "runtime", "timing", "collector"].includes(item.kind) &&
      ["high", "medium", "low", "unknown"].includes(item.confidence) && typeof item.rule === "string" &&
      (item.raw === null || typeof item.raw === "string") && (item.locator === null ||
        (typeof item.locator === "object" && !Array.isArray(item.locator))) &&
      (item.method == null || typeof item.method === "string") &&
      (item.status == null || (Number.isInteger(item.status) && item.status >= 100 && item.status <= 599)),
      "근거의 유형, 관측값, 규칙 또는 자료 참조를 확인하세요.");
  }
  for (const item of run.edges) {
    check(model.originals.has(refKey(run.id, item.fromId)) && model.originals.has(refKey(run.id, item.toId)) &&
      local(item.contextPageId, "pages"), "수집 관계가 가리키는 원본 항목을 찾을 수 없습니다.");
    check(RELATION_TYPES.includes(item.type) && !item.derived && actorOK(item.actor) && validActorType(item), "수집 관계의 유형 또는 actor가 맞지 않습니다.");
    check(acceptsTarget(item.type, model.originals.get(refKey(run.id, item.toId))), "수집 관계의 유형과 도착 항목이 맞지 않습니다.");
    check(Array.isArray(item.evidenceIds) && item.evidenceIds.length > 0 &&
      item.evidenceIds.every(id => model.evidence.has(refKey(run.id, id))), "수집 관계의 근거를 찾을 수 없습니다.");
    const facts = item.evidenceIds.map(id => model.evidence.get(refKey(run.id, id)).item);
    check(facts.every(ev => ev.contextPageId === null || item.contextPageId === null || ev.contextPageId === item.contextPageId),
      "같은 관계에 다른 문서의 근거가 연결되었습니다.");
    if (item.type === "invokes_request") {
      check(facts.some(ev => ev.kind === "runtime" && ev.actor === "application") &&
        facts.every(ev => ev.actor !== "collector") && model.originals.get(refKey(run.id, item.toId)).field === "endpoints",
        "앱 호출에는 같은 문서의 앱 호출 관측 근거가 필요합니다.");
    }
    if (item.type === "collector_fetches") check(facts.some(ev => ev.kind === "collector" && ev.actor === "collector") &&
      facts.every(ev => ev.actor !== "application"), "수집기 요청의 관측 근거를 확인하세요.");
  }
  for (const id of records(run.pageMap, "pageIds")) {
    check(model.originals.get(refKey(run.id, id))?.field === "pages", "페이지맵의 페이지 참조가 끊어졌습니다.");
    model.mapSourceNodes.add(refKey(run.id, id));
  }
  for (const id of records(run.pageMap, "edgeIds")) {
    const record = model.sourceEdges.get(refKey(run.id, id));
    check(record && ["links_to", "has_route"].includes(record.item.type) &&
      model.mapSourceNodes.has(refKey(run.id, record.item.fromId)) && model.mapSourceNodes.has(refKey(run.id, record.item.toId)),
      "페이지맵에 기록된 두 페이지의 탐색 관계를 찾을 수 없습니다.");
    model.mapSourceEdges.add(refKey(run.id, id));
  }
  for (const issue of records(run, "issues")) model.issues.push({ ...issue, runId: run.id });
  for (const message of records(run.coverage, "limitations")) model.limits.push({ message, runId: run.id });
}

function validActorType(edge) {
  return (edge.type !== "invokes_request" || edge.actor === "application") &&
    (edge.type !== "collector_fetches" || edge.actor === "collector");
}

function rawNode(field, item) {
  if (field === "sites") return ["site", item.origin];
  if (field === "pages") return ["page", item.url];
  if (field === "resources") {
    return [["script", "inline"].includes(item.kind) ? "script" : "resource", item.url ?? item.id];
  }
  return [item.resolution === "unresolved" ? "unresolved" : "endpoint", item.resolvedUrl ?? item.template ?? item.raw];
}

function registerNode(model, data) {
  check(validId(data.id) && !model.nodeById.has(data.id) && Object.hasOwn(NODE_TYPES, data.type) &&
    data.type !== "group" && typeof data.label === "string", "그래프 노드 ID, 유형 또는 label을 확인하세요.");
  const source = data.sourceRefs.map(ref => model.originals.get(keyOf(ref)));
  check(source.length && source.every(row => row && rawNode(row.field, row.item)[0] === data.type),
    "그래프 노드가 가리키는 원본 자료와 유형을 확인하세요.");
  const origins = new Set();
  for (const { item } of source) {
    const origin = urlParts(item.resolvedUrl ?? item.url ?? item.origin ?? item.baseUrl)?.origin;
    if (origin) origins.add(origin);
  }
  const node = { ...data, source, origins, short: shortLabel(data.label, data.type), incidents: [], evidence: new Set(),
    runs: new Set(data.sourceRefs.map(ref => ref.runId)), pageMap: data.sourceRefs.some(ref => model.mapSourceNodes.has(keyOf(ref))) };
  model.nodes.push(node);
  model.nodeById.set(node.id, node);
  for (const ref of data.sourceRefs) {
    const key = keyOf(ref);
    check(!model.nodeForSource.has(key), "하나의 원본 항목을 여러 그래프 노드가 소유합니다.");
    model.nodeForSource.set(key, node);
  }
}

function registerEdge(model, data) {
  check(validId(data.id) && !model.edgeById.has(data.id) && !model.nodeById.has(data.id) &&
    model.nodeById.has(data.sourceId) && model.nodeById.has(data.targetId), "그래프 관계 ID 또는 양 끝 노드가 잘못되었습니다.");
  check(data.contextPageId === null || model.nodeById.get(data.contextPageId)?.type === "page", "그래프 관계의 문서 참조가 끊어졌습니다.");
  check(actorOK(data.actor) && validActorType(data), "그래프 관계 actor를 확인하세요.");
  if (data.derived) {
    check(data.type === "page_endpoint_candidate" && data.actor === "unknown" && !data.sourceEdgeRefs.length &&
      typeof data.derivationRule === "string" && data.basisEdgeIds?.length, "파생 관계의 규칙과 기반 관계가 필요합니다.");
  } else {
    check(RELATION_TYPES.includes(data.type) && data.derived === false && data.sourceEdgeRefs.length &&
      data.sourceEdgeRefs.every(ref => model.sourceEdges.get(keyOf(ref))?.item.type === data.type),
      "직접 관계의 유형과 원래 관계 참조를 확인하세요.");
  }
  const evidence = data.evidenceRefs.map(ref => model.evidence.get(keyOf(ref)));
  check(evidence.length && evidence.every(Boolean), "그래프 관계에 연결된 원래 근거를 찾을 수 없습니다.");
  if (!data.derived) {
    const expected = new Set();
    for (const ref of data.sourceEdgeRefs) {
      const raw = model.sourceEdges.get(keyOf(ref)).item;
      const nodeId = id => id === null ? null : model.nodeForSource.get(refKey(ref.runId, id))?.id;
      check(nodeId(raw.fromId) === data.sourceId && nodeId(raw.toId) === data.targetId &&
        nodeId(raw.contextPageId) === data.contextPageId && raw.actor === data.actor, "직접 관계의 문맥 또는 양 끝 노드가 원본과 다릅니다.");
      for (const id of raw.evidenceIds) expected.add(refKey(ref.runId, id));
    }
    check(expected.size === evidence.length && data.evidenceRefs.every(ref => expected.has(keyOf(ref))),
      "직접 관계의 근거가 원래 관계와 다릅니다.");
  }
  const edge = { ...data, evidence, category: relationClass(data), runs: new Set(data.evidenceRefs.map(ref => ref.runId)),
    pageMap: !data.derived && data.sourceEdgeRefs.some(ref => model.mapSourceEdges.has(keyOf(ref))) };
  model.edges.push(edge);
  model.edgeById.set(edge.id, edge);
  for (const id of new Set([edge.sourceId, edge.targetId])) {
    const node = model.nodeById.get(id);
    node.incidents.push(edge);
    for (const record of evidence) node.evidence.add(record);
  }
}

function directGraph(model) {
  const originGroups = new Map();
  for (const { ref, field, item } of model.originals.values()) {
    const [type, label] = rawNode(field, item);
    const id = keyOf(ref);
    registerNode(model, { id, type, label, sourceRefs: [ref] });
    const origin = urlParts(label)?.origin;
    if (origin && type !== "site") {
      if (!originGroups.has(origin)) originGroups.set(origin, []);
      originGroups.get(origin).push(id);
    }
  }
  for (const { ref, item } of model.sourceEdges.values()) {
    const key = id => refKey(ref.runId, id);
    registerEdge(model, { id: keyOf(ref), type: item.type, actor: item.actor, derived: false,
      sourceId: key(item.fromId), targetId: key(item.toId), contextPageId: item.contextPageId === null ? null : key(item.contextPageId),
      sourceEdgeRefs: [ref], evidenceRefs: item.evidenceIds.map(id => ({ runId: ref.runId, id })) });
  }
  for (const [origin, memberIds] of originGroups) {
    if (memberIds.length >= 2) model.groups.push({ id: "group:" + origin, label: origin, candidate: false, rule: "origin", memberIds });
  }
}

export function buildModel(input) {
  const kind = checkEnvelope(input);
  const analysis = kind === "wem.analysis";
  const source = analysis ? input.source : input;
  checkEnvelope(source, "wem.scan");
  const runs = records(source, "runs");
  check(runs.length > 0, "하나 이상의 실행 기록이 필요합니다.");
  const model = { input, kind, version: analysis ? input.analysisVersion : input.schemaVersion, runs,
    nodes: [], edges: [], groups: [], issues: [], limits: [],
    runById: new Map(), originals: new Map(), sourceEdges: new Map(), evidence: new Map(),
    nodeById: new Map(), nodeForSource: new Map(), edgeById: new Map(), groupById: new Map(), mapSourceNodes: new Set(), mapSourceEdges: new Set() };
  for (const run of runs) indexRun(run, model);
  if (analysis) {
    const provenance = records(input, "sourceRuns");
    check(input.normalization && typeof input.normalization.rulesVersion === "string" &&
      typeof input.normalization.generatedAt === "string" && input.normalization.options && provenance.length > 0 &&
      provenance.every(row => model.runById.has(row?.runId) && Array.isArray(row.inputSha256s) &&
        row.inputSha256s.length && row.inputSha256s.every(hash => typeof hash === "string")),
      "분석 규칙과 입력 실행 정보가 필요합니다.");
    if (input.normalization.rulesVersion !== "1") {
      throw new InputError("지원하지 않는 정규화 규칙 · " + input.normalization.rulesVersion, "unsupported-version");
    }
    for (const node of records(input.graph, "nodes")) {
      records(node, "sourceRefs");
      registerNode(model, node);
    }
    for (const edge of records(input.graph, "edges")) {
      records(edge, "evidenceRefs");
      records(edge, "sourceEdgeRefs");
      registerEdge(model, edge);
    }
    for (const edge of model.edges) {
      if (!edge.derived) continue;
      const basis = edge.basisEdgeIds.map(id => model.edgeById.get(id));
      check(basis.every(item => item?.derived === false), "파생 관계의 직접 기반 간선이 없습니다.");
      const evidence = new Set(basis.flatMap(item => item.evidence));
      check(evidence.size === edge.evidence.length && edge.evidence.every(item => evidence.has(item)),
        "파생 관계의 근거가 기반 간선에서 확인되지 않습니다.");
    }
    for (const group of records(input.graph, "groups")) model.groups.push(group);
    for (const issue of records(input, "issues")) model.issues.push(issue);
  } else directGraph(model);
  for (const group of model.groups) {
    check(validId(group.id) && !model.groupById.has(group.id) && !model.nodeById.has(group.id) && !model.edgeById.has(group.id) &&
      typeof group.label === "string" && typeof group.rule === "string" && typeof group.candidate === "boolean" &&
      Array.isArray(group.memberIds) && group.memberIds.length &&
      group.memberIds.every(id => model.nodeById.has(id)), "표시 그룹의 ID와 원래 멤버를 확인하세요.");
    model.groupById.set(group.id, group);
  }
  // Resource Timing and other records can name a document/resource without establishing a call edge.
  for (const record of model.evidence.values()) {
    for (const id of [record.item.contextPageId, record.item.resourceId]) {
      if (id !== null) model.nodeForSource.get(refKey(record.ref.runId, id))?.evidence.add(record);
    }
  }
  model.fixture = runs.some(run => run.provenance?.kind === "fixture");
  model.partial = model.issues.length > 0 || runs.some(run => !run.endedAt ||
    /budget|limit|stop|cancel|timeout|error|abort/i.test(run.stopReason ?? "") ||
    run.resources.some(item => ["partial", "failed"].includes(item.parseStatus)));
  return model;
}
