"""Build facts from direct source relations before optional display projections."""

from collections import defaultdict

from .identity import COLLECTIONS, RULE, direct_key, group_value, node_key, stable_id
from .io import WEMError


def refs(pairs):
    return [{"runId": run_id, "id": raw_id} for run_id, raw_id in sorted(pairs)]


def _checked_id(prefix, key, used):
    identifier = stable_id(prefix, key)
    if used.setdefault(identifier, key) != key:
        raise WEMError(f"identity digest collision: {identifier}")
    return identifier


def _build_groups(nodes, route_groups, used):
    buckets = defaultdict(list)
    rules = ["origin", "numeric-or-uuid-path"] if route_groups else ["origin"]
    for node in nodes.values():
        for rule in rules:
            value = group_value(rule, node)
            if value is not None:
                buckets[(rule, value)].append(node["id"])
    groups = []
    for (rule, value), members in buckets.items():
        candidate = rule == "numeric-or-uuid-path"
        if candidate and len(members) < 2:
            continue
        groups.append({"id": _checked_id("g", [rule, value], used), "label": value, "rule": rule,
                       "candidate": candidate, "memberIds": sorted(members)})
    return sorted(groups, key=lambda group: group["id"])


def _supported_candidates(run, direct_ids, mapped):
    """Only combine records that share a run, source resource and page context."""
    loads = defaultdict(set)
    for edge in run["edges"]:
        if edge["type"] == "references_script" and edge["contextPageId"] == edge["fromId"]:
            loads[(edge["fromId"], edge["toId"])].add(direct_ids[edge["id"]])
    for edge in run["edges"]:
        page = edge["contextPageId"]
        if edge["type"] != "references_endpoint" or page is None:
            continue
        for load in loads.get((page, edge["fromId"]), ()):
            yield (mapped[page], mapped[edge["toId"]]), (load, direct_ids[edge["id"]])


def build_graph(scan, derive=False, route_groups=False):
    nodes, edges, keys = {}, {}, {}
    evidence = defaultdict(set)
    candidates = defaultdict(set)
    observed = set()
    for run in scan["runs"]:
        run_id = run["id"]
        mapped, direct_ids = {}, {}
        for collection in COLLECTIONS:
            for item in run[collection]:
                key = node_key(run, collection, item)
                identifier = _checked_id("n", key, keys)
                label = key[1] or item.get("raw") or item["id"]
                node = nodes.setdefault(identifier, {"id": identifier, "type": key[0], "label": label,
                                                     "identityKey": key, "sourceRefs": set()})
                node["sourceRefs"].add((run_id, item["id"]))
                mapped[item["id"]] = identifier
        for raw in run["edges"]:
            key = direct_key(raw, mapped)
            identifier = _checked_id("e", key, keys)
            direct_ids[raw["id"]] = identifier
            kind, source, target, context, actor = key
            edge = edges.setdefault(identifier, {"id": identifier, "type": kind, "sourceId": source,
                                                "targetId": target, "contextPageId": context, "actor": actor,
                                                "derived": False, "sourceEdgeRefs": set()})
            edge["sourceEdgeRefs"].add((run_id, raw["id"]))
            evidence[identifier].update((run_id, ev) for ev in raw["evidenceIds"])
            if kind == "invokes_request":
                observed.add((context or source, target))
        if derive:
            for pair, basis in _supported_candidates(run, direct_ids, mapped):
                candidates[pair].update(basis)

    for (page, target), basis in candidates.items():
        if (page, target) in observed or nodes[target]["type"] != "endpoint":
            continue
        basis_ids = sorted(basis)
        key = ["page_endpoint_candidate", page, target, page, "unknown", RULE, *basis_ids]
        identifier = _checked_id("e", key, keys)
        edges[identifier] = {"id": identifier, "type": key[0], "sourceId": page, "targetId": target,
                             "contextPageId": page, "actor": "unknown", "derived": True,
                             "basisEdgeIds": basis_ids, "derivationRule": RULE, "sourceEdgeRefs": set()}
        for edge_id in basis_ids:
            evidence[identifier].update(evidence[edge_id])

    for node in nodes.values():
        node["sourceRefs"] = refs(node["sourceRefs"])
    for edge_id, edge in edges.items():
        edge["sourceEdgeRefs"] = refs(edge["sourceEdgeRefs"])
        edge["evidenceRefs"] = refs(evidence[edge_id])
    return {"nodes": [nodes[k] for k in sorted(nodes)], "edges": [edges[k] for k in sorted(edges)],
            "groups": _build_groups(nodes, route_groups, keys)}
