"""Create a standalone versioned analysis, retaining the complete source scan."""

from collections import defaultdict
from datetime import datetime, timezone

from . import masking
from .graph import build_graph
from .identity import RULE
from .merge import original_inputs
from .summary import graph_counts


def normalize(item, derive=False, route_groups=False, mask=False):
    source = masking.mask(item.data) if mask else item.data
    graph = build_graph(source, derive, route_groups)
    hashes = defaultdict(set)
    for entry in original_inputs(item):
        for run_id in entry["runIds"]:
            key = masking.token("run", run_id) if mask else run_id
            hashes[key].add(entry["sha256"])
    options = {"derive": [RULE] if derive else [],
               "groups": ["origin", "numeric-or-uuid-path"] if route_groups else ["origin"],
               "masking": masking.POLICY if mask else None}
    issues = [{"code": "unresolved-endpoint", "message": ep["reason"], "runId": run["id"], "entityId": ep["id"]}
              for run in source["runs"] for ep in run["endpoints"] if ep["resolution"] == "unresolved"]
    return {
        "kind": "wem.analysis", "analysisVersion": "1.0",
        "normalization": {"engine": "wem-python", "engineVersion": "1.0", "rulesVersion": "1",
                          "options": options, "inputSha256": item.sha256,
                          "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")},
        "sourceRuns": [{"runId": key, "inputSha256s": sorted(vals)} for key, vals in sorted(hashes.items())],
        "source": source, "graph": graph, "issues": sorted(issues, key=lambda issue: (issue["runId"], issue["entityId"])),
        "stats": {**graph_counts(graph), "evidence": sum(len(run["evidence"]) for run in source["runs"])},
    }
