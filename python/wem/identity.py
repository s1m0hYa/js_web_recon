"""Stable semantic identifiers. Recorded concrete URLs are opaque strings."""

import re
from urllib.parse import urlsplit

from .io import digest

COLLECTIONS = ("sites", "pages", "resources", "endpoints")
RULE = "page-script-endpoint/v1"
MASK_POLICY = "wem-pseudonyms/v1"
ROUTE_SEGMENT = re.compile(r"^(?:[0-9]+|[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12})$")


def stable_id(prefix, key):
    return prefix + "-" + digest(key)


def _source_identity(run_id, collection, item):
    if collection == "sites":
        return ["site", item["origin"]]
    if collection == "pages":
        return ["page", item["url"]]
    if collection == "resources":
        kind = "script" if item["kind"] in ("script", "inline") else "resource"
        if item["url"] is not None and item["kind"] != "inline":
            return [kind, item["url"]]
    else:
        if item["resolution"] == "resolved":
            return ["endpoint", item["requestUrl"] or item["resolvedUrl"]]
        kind = "unresolved"
    # No concrete address. Keep the occurrence local to its original document
    # and record, whose evidence resolves to the original locator(s).
    return [kind, None, run_id, item.get("contextPageId"), item.get("resourceId"), item["id"]]


def node_key(run, collection, item):
    key = _source_identity(run["id"], collection, item)
    mask = run["provenance"].get("masking")
    if mask:
        if mask == MASK_POLICY:
            namespace = run["provenance"].get("maskingNamespace")
            return [*key, "masking", MASK_POLICY, namespace] if namespace else [*key, "masking", MASK_POLICY]
        # Console aliases (and unfamiliar masking policies) are local to their run.
        return [*key, "masking", digest(mask), run["id"]]
    return key


def direct_key(edge, mapped):
    context = edge["contextPageId"]
    return [edge["type"], mapped[edge["fromId"]], mapped[edge["toId"]],
            mapped[context] if context is not None else None, edge["actor"]]


def origin_of(address):
    if not address:
        return None
    try:
        parts = urlsplit(address)
        host = parts.hostname
        port = parts.port
    except ValueError:
        return None
    if not host or parts.scheme not in ("https", "http", "wss", "ws"):
        return None
    if ":" in host:
        host = "[" + host + "]"
    default = 443 if parts.scheme in ("https", "wss") else 80
    return parts.scheme + "://" + host + (f":{port}" if port is not None and port != default else "")


def group_value(rule, node):
    address = node["identityKey"][1]
    if node["type"] == "site":
        return None
    origin = origin_of(address)
    if rule == "origin":
        return origin
    if rule != "numeric-or-uuid-path" or node["type"] != "endpoint" or origin is None:
        return None
    segments = urlsplit(address).path.split("/")
    if any(ROUTE_SEGMENT.fullmatch(part) for part in segments):
        return origin + "/".join("{id}" if ROUTE_SEGMENT.fullmatch(part) else part for part in segments)
    return None
