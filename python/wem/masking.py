"""Create a pseudonymous scan for a separate analysis export."""

from .identity import MASK_POLICY as POLICY, origin_of
from .io import digest

def token(domain, value):
    if value is None:
        return None
    return domain + "-" + digest([POLICY, domain, value])


def _address(value, origin_only=False):
    if value is None:
        return None
    origin = origin_of(value)
    if origin is None:
        return "urn:wem:" + token("address", value)
    hashed = digest([POLICY, "origin", origin])
    masked_origin = f"https://{hashed[:32]}.{hashed[32:]}.wem.invalid"
    return masked_origin if origin_only else masked_origin + "/" + token("address", value)


def _copy(row, keys):
    return {key: row[key] for key in keys if key in row}


def _record(name, row):
    result = {"id": token("item", row["id"])}
    if name == "sites":
        result.update(origin=_address(row["origin"], origin_only=True), ip=None)
    elif name == "pages":
        result.update(kind=row["kind"], siteId=token("item", row["siteId"]),
                      url=_address(row["url"]), baseUrl=_address(row["baseUrl"]))
    elif name == "resources":
        result.update(_copy(row, ("kind", "acquiredAt", "byteLength", "sha256", "parseStatus")))
        result.update(url=_address(row["url"]), acquisition=token("acquisition", row["acquisition"]))
        if "sourceMapEvidenceIds" in row:
            result["sourceMapEvidenceIds"] = [token("item", eid) for eid in row["sourceMapEvidenceIds"]]
    elif name == "endpoints":
        result.update(_copy(row, ("resolution", "scope", "referenceKind")))
        for key in ("baseUrl", "requestUrl", "resolvedUrl"):
            result[key] = _address(row[key])
        for key in ("rule", "reason", "raw", "template"):
            if key in row:
                result[key] = token(key, row[key])
    elif name == "evidence":
        result.update(_copy(row, ("kind", "actor", "confidence", "status", "phase", "observedAt")))
        result.update(rule=token("rule", row["rule"]), raw=token("raw", row["raw"]), snippet=None)
        method = row.get("method")
        result["method"] = method if method in ("GET", "HEAD", "POST", "PUT", "DELETE", "PATCH", "OPTIONS") else None
        locator = row["locator"]
        if locator is not None:
            location = _copy(locator, ("line", "column", "offset"))
            if "selector" in locator:
                location["selector"] = token("selector", locator["selector"])
            locator = location or None
        result["locator"] = locator
    else:
        result.update(_copy(row, ("type", "actor", "derived")))
        result["evidenceIds"] = [token("item", eid) for eid in row["evidenceIds"]]
    for key in ("contextPageId", "resourceId", "sourceMapResourceId", "fromId", "toId"):
        if key in row:
            result[key] = token("item", row[key])
    return result


def mask(scan):
    result = {"kind": scan["kind"], "schemaVersion": scan["schemaVersion"], "runs": []}
    for run in scan["runs"]:
        masked = _copy(run, ("mode", "startedAt", "endedAt"))
        masked.update(id=token("run", run["id"]), seedUrl=_address(run["seedUrl"]),
                      settings={"masking": POLICY}, stopReason=token("reason", run["stopReason"]),
                      provenance={"kind": run["provenance"]["kind"], "masking": POLICY})
        if run["provenance"].get("masking"):
            masked["provenance"]["maskingNamespace"] = token("prior-mask", [run["id"], run["provenance"]["masking"]])
        for name in ("sites", "pages", "resources", "endpoints", "evidence", "edges"):
            masked[name] = [_record(name, row) for row in run[name]]
        masked["urls"] = [_address(url) for url in run["urls"]]
        masked["pageMap"] = {key: [token("item", item) for item in run["pageMap"][key]]
                             for key in ("pageIds", "edgeIds")}
        masked["issues"] = [{"code": token("code", row["code"]), "message": "[masked]"} for row in run["issues"]]
        masked["coverage"] = {
            "counts": {key: len(masked[key]) for key in ("sites", "pages", "resources", "endpoints", "evidence", "edges")},
            "limitations": ["[masked]" for _ in run["coverage"]["limitations"]],
        }
        result["runs"].append(masked)
    if "inputs" in scan:
        result["inputs"] = [{"sha256": entry["sha256"], "runIds": [token("run", rid) for rid in entry["runIds"]]}
                            for entry in scan["inputs"]]
    return result
