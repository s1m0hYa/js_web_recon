"""Merge disjoint run namespaces and retain the hashes of original inputs."""

from .identity import COLLECTIONS
from .io import WEMError, canonical, digest


def original_inputs(item):
    data = item.data
    metadata = {k: v for k, v in data.items() if k not in ("kind", "schemaVersion", "runs", "inputs")}
    inherited = list(data.get("inputs", []))
    covered = {run_id for entry in inherited for run_id in entry["runIds"]}
    additional = [r["id"] for r in data["runs"] if r["id"] not in covered or metadata]
    if additional:
        entry = {"sha256": item.sha256, "runIds": sorted(additional)}
        if metadata:
            entry["metadata"] = metadata
        inherited.append(entry)
    return inherited


def ordered_run(run):
    result = dict(run)
    for name in (*COLLECTIONS, "evidence"):
        result[name] = sorted(run[name], key=lambda record: record["id"])
    result["edges"] = [
        {**entry, "evidenceIds": sorted(entry["evidenceIds"])}
        for entry in sorted(run["edges"], key=lambda edge: edge["id"])
    ]
    result["urls"] = sorted(run["urls"])
    result["pageMap"] = {**run["pageMap"], "pageIds": sorted(run["pageMap"]["pageIds"]),
                         "edgeIds": sorted(run["pageMap"]["edgeIds"])}
    return result


def merge(items):
    runs, fingerprints, sources = {}, {}, {}
    for item in items:
        for run in item.data["runs"]:
            run_id = run["id"]
            ordered = ordered_run(run)
            fingerprint = digest(ordered)
            if run_id in fingerprints and fingerprints[run_id][0] != fingerprint:
                raise WEMError(f"conflicting run {run_id!r} in {fingerprints[run_id][1]} and {item.path}")
            runs[run_id] = ordered
            fingerprints[run_id] = (fingerprint, item.path)
        for entry in original_inputs(item):
            other = {k: v for k, v in entry.items() if k != "runIds"}
            key = canonical(other)
            sources.setdefault(key, (other, set()))[1].update(entry["runIds"])
    return {"kind": "wem.scan", "schemaVersion": "1.0",
            "runs": [runs[k] for k in sorted(runs)],
            "inputs": [{**other, "runIds": sorted(run_ids)}
                       for _, (other, run_ids) in sorted(sources.items())]}
