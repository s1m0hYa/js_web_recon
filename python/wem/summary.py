"""Counts of stored records, with graph projections reported separately."""

from .identity import COLLECTIONS


def summary(data):
    analysis = data["kind"] == "wem.analysis"
    scan = data["source"] if analysis else data
    runs = scan["runs"]
    result = {"kind": data["kind"], "version": data["analysisVersion"] if analysis else data["schemaVersion"],
              "runs": len(runs)}
    for name in (*COLLECTIONS, "evidence", "edges", "issues"):
        result[name] = sum(len(run[name]) for run in runs)
    result["unresolvedEndpoints"] = sum(row["resolution"] == "unresolved" for run in runs for row in run["endpoints"])
    result["readOrParseFailures"] = sum(row["parseStatus"] == "failed" for run in runs for row in run["resources"])
    result["observedFailures"] = sum(row.get("phase") == "failure" for run in runs for row in run["evidence"])
    if analysis:
        result["graph"] = graph_counts(data["graph"])
        result["normalizationIssues"] = len(data["issues"])
    return result


def graph_counts(graph):
    derived = sum(edge["derived"] for edge in graph["edges"])
    return {"nodes": len(graph["nodes"]), "edges": len(graph["edges"]),
            "directEdges": len(graph["edges"]) - derived, "derivedEdges": derived, "groups": len(graph["groups"])}
