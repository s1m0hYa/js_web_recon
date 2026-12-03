const includes = (text, q) => String(text ?? "").toLowerCase().includes(q);

function scopeEdge(edge, f) {
  if (!f.categories.has(edge.category) || (f.relation && f.relation !== edge.type) ||
      (f.actor && f.actor !== edge.actor) || (f.run && !edge.runs.has(f.run))) return false;
  if (f.observation && (edge.category === "application") !== (f.observation === "observed")) return false;
  if (!f.method && !f.status) return true;
  return edge.evidence.some(({ ref, item }) => {
    const method = item.method ?? "unknown";
    const status = item.status == null ? "unknown" : Math.trunc(item.status / 100) + "xx";
    return (!f.run || ref.runId === f.run) && (!f.method || f.method === method) && (!f.status || f.status === status);
  });
}

function expand(ids, edges, steps) {
  const reached = new Set(ids);
  let frontier = new Set(ids);
  for (let step = 0; step < steps && frontier.size; step++) {
    const next = new Set();
    for (const { sourceId, targetId } of edges) {
      if (frontier.has(sourceId) && !reached.has(targetId)) next.add(targetId);
      if (frontier.has(targetId) && !reached.has(sourceId)) next.add(sourceId);
    }
    for (const id of next) reached.add(id);
    frontier = next;
  }
  return reached;
}

export function filterGraph(model, state) {
  const f = state.filters;
  const map = state.view === "map";
  let nodes = model.nodes.filter(node => (!map || node.pageMap) && f.nodeTypes.has(node.type) &&
    (!f.run || node.runs.has(f.run)) && (!f.origin || node.origins.has(f.origin)));
  let ids = new Set(nodes.map(node => node.id));
  let edges = model.edges.filter(edge => (!map || edge.pageMap) && ids.has(edge.sourceId) && ids.has(edge.targetId) && scopeEdge(edge, f));
  if (f.relation || f.actor || f.method || f.status || f.observation) {
    const incident = new Set();
    for (const edge of edges) { incident.add(edge.sourceId); incident.add(edge.targetId); }
    nodes = nodes.filter(node => incident.has(node.id));
  }
  if (state.neighborhood) {
    const { id, depth } = state.neighborhood;
    const reachable = expand([id], edges, depth);
    nodes = nodes.filter(node => reachable.has(node.id));
    edges = edges.filter(edge => reachable.has(edge.sourceId) && reachable.has(edge.targetId));
  }
  const q = f.query.trim().toLowerCase();
  let searchResults = [];
  if (q) {
    const matchedNodes = nodes.filter(node => [node.label, node.type, node.id].some(value => includes(value, q)) ||
      node.sourceRefs.some(ref => includes(ref.id, q)));
    const matchedEdges = edges.filter(edge => [edge.type, edge.category, edge.id].some(value => includes(value, q)) ||
      edge.sourceEdgeRefs.some(ref => includes(ref.id, q)) || edge.evidence.some(({ ref, item }) => includes(ref.id, q) || includes(item.raw, q)));
    searchResults = [...matchedNodes.map(({ id }) => ({ kind: "node", id })), ...matchedEdges.map(({ id }) => ({ kind: "edge", id }))];
    const hitNodes = new Set(matchedNodes.map(node => node.id));
    const hitEdges = new Set(matchedEdges.map(edge => edge.id));
    edges = edges.filter(edge => hitEdges.has(edge.id) || hitNodes.has(edge.sourceId) || hitNodes.has(edge.targetId));
    ids = new Set(hitNodes);
    for (const edge of edges) { ids.add(edge.sourceId); ids.add(edge.targetId); }
    nodes = nodes.filter(node => ids.has(node.id));
  }
  return { nodes, edges, searchResults };
}

export function visibleGraph(model, state, filtered) {
  const owners = new Map();
  if (state.view !== "map") {
    for (const group of model.groups) {
      if (!state.collapsed.has(group.id)) continue;
      for (const id of group.memberIds) if (!owners.has(id)) owners.set(id, group);
    }
  }
  const visuals = new Map();
  for (const node of filtered.nodes) {
    const group = owners.get(node.id);
    if (!group) { visuals.set(node.id, node); continue; }
    if (!visuals.has(group.id)) visuals.set(group.id, { ...group, type: "group", short: group.label, visibleMembers: 0 });
    visuals.get(group.id).visibleMembers++;
  }
  const visualId = id => owners.get(id)?.id ?? id;
  const selected = state.selected;
  const priorities = new Set();
  const prioritized = selection => {
    if (!selection) return;
    if (selection.kind === "edge") {
      const edge = model.edgeById.get(selection.id);
      if (edge) { priorities.add(visualId(edge.sourceId)); priorities.add(visualId(edge.targetId)); }
    } else priorities.add(visualId(selection.id));
  };
  prioritized(selected);
  for (const hit of filtered.searchResults.slice(0, 4)) prioritized(hit);
  const anchor = selected?.kind === "node" ? selected.id : state.neighborhood?.id;
  if (anchor) {
    for (const edge of filtered.edges) {
      if (edge.sourceId === anchor || edge.targetId === anchor) {
        priorities.add(visualId(edge.sourceId));
        priorities.add(visualId(edge.targetId));
      }
    }
  }
  // When the dataset is larger than the canvas budget, show connections before isolated items.
  if (visuals.size > state.nodeBudget) {
    for (const edge of filtered.edges) {
      priorities.add(visualId(edge.sourceId)); priorities.add(visualId(edge.targetId));
      if (priorities.size >= state.nodeBudget) break;
    }
  }
  const order = new Set([...priorities, ...visuals.keys()]);
  const nodeIds = new Set();
  for (const id of order) {
    if (visuals.has(id)) nodeIds.add(id);
    if (nodeIds.size >= state.nodeBudget) break;
  }
  const edges = [];
  let foldedEdges = 0;
  for (const edge of filtered.edges) {
    const from = visualId(edge.sourceId), to = visualId(edge.targetId);
    if (from === to && owners.has(edge.sourceId) && owners.has(edge.targetId)) { foldedEdges++; continue; }
    if (nodeIds.has(from) && nodeIds.has(to)) {
      const visual = { edge, from, to };
      if (selected?.kind === "edge" && selected.id === edge.id) edges.unshift(visual);
      else if (edges.length < state.edgeBudget) edges.push(visual);
    }
  }
  const nodes = [...visuals.values()].filter(node => nodeIds.has(node.id));
  return { nodes, edges: edges.slice(0, state.edgeBudget), foldedEdges, groups: nodes.filter(n => n.type === "group").length };
}
