"""Check WEM references, provenance and relation semantics after structural validation."""

from .graph import build_graph
from .identity import COLLECTIONS
from .io import WEMError, canonical
from .schema import check_structure
from .summary import graph_counts


def _index(rows, field, where):
    result = {}
    for entry in rows:
        key = entry[field]
        if key in result:
            raise WEMError(f"{where}: duplicate {field} {key!r}")
        result[key] = entry
    return result


def _ref(key, index, where):
    if key is not None and (not isinstance(key, str) or key not in index):
        raise WEMError(f"{where}: missing reference {key!r}")


REFERENCE_KIND = {"links_to": "page", "has_route": "route", "imports": "script", "references_script": "script",
                  "references_endpoint": "endpoint", "invokes_request": "endpoint"}


def _target(edge, by_type, label):
    expected = REFERENCE_KIND.get(edge["type"])
    if expected is None:
        return
    target = edge["toId"]
    candidate = by_type["endpoints"].get(target)
    if candidate is not None:
        # Historical endpoint candidates omit referenceKind. A script/page/route
        # can be stored here only when its address is still unresolved.
        if candidate.get("referenceKind", "endpoint") == expected and (
            candidate["resolution"] == "unresolved" or expected == "endpoint"
        ):
            return
    elif expected in ("page", "route") and target in by_type["pages"]:
        return
    elif expected == "script" and by_type["resources"].get(target, {}).get("kind") in ("script", "inline"):
        return
    raise WEMError(f"{label}: target {target!r} is incompatible with reference kind {expected!r}")


def _run(run):
    where = f"run {run['id']!r}"
    all_ids = set()
    by_type = {}
    for name in (*COLLECTIONS, "evidence", "edges"):
        index = _index(run[name], "id", f"{where}.{name}")
        shared = all_ids.intersection(index)
        if shared:
            raise WEMError(f"{where}: local ID used in two collections: {min(shared)!r}")
        all_ids.update(index)
        by_type[name] = index
    pages = by_type["pages"]
    resources = by_type["resources"]
    entities = set().union(*(by_type[name] for name in COLLECTIONS))
    for site in run["sites"]:
        clues = site.get("technologies", [])
        if not isinstance(clues, list):
            raise WEMError(f"{where}: technologies must be an array")
        for clue in clues:
            if isinstance(clue, dict) and "evidenceIds" in clue:
                if not isinstance(clue["evidenceIds"], list):
                    raise WEMError(f"{where}: invalid technology evidenceIds")
                for key in clue["evidenceIds"]:
                    _ref(key, by_type["evidence"], f"{where}.sites.technologies")
    for page in run["pages"]:
        _ref(page["siteId"], by_type["sites"], f"{where}.pages.siteId")
    for name in ("resources", "endpoints", "evidence", "issues"):
        for row in run[name]:
            _ref(row.get("contextPageId"), pages, f"{where}.{name}.contextPageId")
            _ref(row.get("resourceId"), resources, f"{where}.{name}.resourceId")
    for resource in resources.values():
        for evidence_id in resource.get("sourceMapEvidenceIds", []):
            _ref(evidence_id, by_type["evidence"], f"{where}.resources.sourceMapEvidenceIds")
            if by_type["evidence"][evidence_id]["resourceId"] != resource["id"]:
                raise WEMError(f"{where}: source map evidence {evidence_id!r} belongs to another resource")
    for item in by_type["evidence"].values():
        _ref(item.get("sourceMapResourceId"), resources, f"{where}.evidence.sourceMapResourceId")
    for endpoint in run["endpoints"]:
        if endpoint.get("referenceKind", "endpoint") not in ("script", "page", "route", "endpoint"):
            raise WEMError(f"{where}.endpoint {endpoint['id']!r}: invalid referenceKind")
    for edge in run["edges"]:
        label = f"{where}.edge {edge['id']!r}"
        _ref(edge["fromId"], entities, label)
        _ref(edge["toId"], entities, label)
        _ref(edge["contextPageId"], pages, label)
        _target(edge, by_type, label)
        observations = set()
        for evidence_id in edge["evidenceIds"]:
            _ref(evidence_id, by_type["evidence"], label)
            item = by_type["evidence"][evidence_id]
            if (edge["contextPageId"] is not None and item["contextPageId"] is not None
                    and edge["contextPageId"] != item["contextPageId"]):
                raise WEMError(f"{label}: evidence {evidence_id!r} belongs to another page context")
            observations.add((item["kind"], item["actor"]))
        if edge["type"] == "invokes_request":
            if ("runtime", "application") not in observations:
                raise WEMError(f"{label}: an application call needs application runtime evidence")
            if any(actor == "collector" for _, actor in observations):
                raise WEMError(f"{label}: collector evidence on an application call")
        if edge["type"] == "collector_fetches":
            if ("collector", "collector") not in observations or any(a == "application" for _, a in observations):
                raise WEMError(f"{label}: invalid evidence for a collector request")
    map_pages = set(run["pageMap"]["pageIds"])
    for page_id in map_pages:
        _ref(page_id, pages, f"{where}.pageMap.pageIds")
    for edge_id in run["pageMap"]["edgeIds"]:
        _ref(edge_id, by_type["edges"], f"{where}.pageMap.edgeIds")
        edge = by_type["edges"][edge_id]
        if edge["type"] not in ("links_to", "has_route") or not {edge["fromId"], edge["toId"]} <= map_pages:
            raise WEMError(f"{where}.pageMap: {edge_id!r} is not a navigation relation")


def _scan(scan):
    runs = _index(scan["runs"], "id", "runs")
    for run in runs.values():
        _run(run)
    for entry in scan.get("inputs", []):
        for key in entry["runIds"]:
            _ref(key, runs, "inputs.runIds")
    return runs


def _graph(analysis):
    graph = analysis["graph"]
    reference = build_graph(analysis["source"], derive=any(e["derived"] for e in graph["edges"]),
                            route_groups=any(g["rule"] == "numeric-or-uuid-path" for g in graph["groups"]))
    # Compare sources and membership as sets. IdentityKey is an ordered tuple.
    fields = {
        "nodes": ("type", "identityKey", "sourceRefs"),
        "edges": ("type", "sourceId", "targetId", "contextPageId", "actor", "derived",
                  "sourceEdgeRefs", "evidenceRefs", "derivationRule", "basisEdgeIds"),
        "groups": ("rule", "candidate", "memberIds"),
    }
    unordered = {"sourceRefs", "sourceEdgeRefs", "evidenceRefs", "memberIds", "basisEdgeIds"}
    for name, keys in fields.items():
        actual = _index(graph[name], "id", f"graph.{name}")
        expected = {row["id"]: row for row in reference[name]}
        for key, original in expected.items():
            if name != "groups" and not original.get("derived") and key not in actual:
                raise WEMError(f"graph.{name}: source record missing from graph ({key})")
        for key, row in actual.items():
            if key not in expected:
                raise WEMError(f"graph.{name}: unsupported identity or evidence path ({key})")
            for field in keys:
                left, right = row.get(field), expected[key].get(field)
                if field in unordered:
                    left = {canonical(v) for v in left or ()}
                    right = {canonical(v) for v in right or ()}
                if left != right:
                    raise WEMError(f"graph.{name}[{key}].{field}: inconsistent with embedded source")


def validate(data):
    check_structure(data)
    if data["kind"] == "wem.scan":
        _scan(data)
        return
    if data["normalization"]["rulesVersion"] != "1":
        raise WEMError("unsupported-version: normalization.rulesVersion")
    runs = _scan(data["source"])
    source_runs = _index(data["sourceRuns"], "runId", "sourceRuns")
    if source_runs.keys() != runs.keys():
        raise WEMError("sourceRuns: run IDs differ from embedded source")
    hashes = {run_id: set(row["inputSha256s"]) for run_id, row in source_runs.items()}
    for entry in data["source"].get("inputs", []):
        if any(entry["sha256"] not in hashes[run_id] for run_id in entry["runIds"]):
            raise WEMError("sourceRuns: missing embedded input digest")
    _graph(data)
    counts = graph_counts(data["graph"])
    counts["evidence"] = sum(len(run["evidence"]) for run in runs.values())
    for name, value in counts.items():
        if name in data["stats"] and data["stats"][name] != value:
            raise WEMError(f"stats.{name}: expected {value}")
