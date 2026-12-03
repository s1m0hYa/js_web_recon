"""Evaluate the keywords used by the two packaged, trusted WEM contracts."""

import datetime
import json
import re
from functools import lru_cache

from .io import WEMError, canonical, read_resource

SCAN = "report.schema.json"
ANALYSIS = "analysis.schema.json"
TYPES = {"array": list, "object": dict, "boolean": bool, "string": str,
         "null": type(None), "integer": int}
TIMESTAMP = re.compile(r"\d{4}-\d\d-\d\d[Tt]\d\d:\d\d:\d\d(?:\.\d+)?(?:[Zz]|[+-]\d\d:\d\d)")


@lru_cache(maxsize=2)
def _schema(name):
    if name not in (SCAN, ANALYSIS):
        raise WEMError(f"unknown local schema {name}")
    return json.loads(read_resource(name, 1024 * 1024))


@lru_cache(maxsize=None)
def _reference(name, ref):
    target, _, fragment = ref.partition("#")
    name = target or name
    node = _schema(name)
    for token in fragment.split("/")[1:]:
        node = node[token]
    return name, node


def _matches(value, rule, name, path):
    try:
        _check(value, rule, name, path)
        return True
    except WEMError:
        return False


def _check(value, rule, name, path):
    if "$ref" in rule:
        target, schema = _reference(name, rule["$ref"])
        _check(value, schema, target, path)
    if "type" in rule:
        types = rule["type"] if isinstance(rule["type"], list) else [rule["type"]]
        if type(value) not in (TYPES[t] for t in types):
            raise WEMError(f"{path}: expected {' or '.join(types)}")
    if "const" in rule and (type(value) is not type(rule["const"]) or value != rule["const"]):
        raise WEMError(f"{path}: expected {rule['const']!r}")
    if "enum" in rule and value not in rule["enum"]:
        raise WEMError(f"{path}: unsupported value {value!r}")
    if isinstance(value, dict):
        for key in rule.get("required", ()):
            if key not in value:
                raise WEMError(f"{path}: missing {key}")
        if len(value) < rule.get("minProperties", 0):
            raise WEMError(f"{path}: too few fields")
        props = rule.get("properties", {})
        extra = rule.get("additionalProperties", True)
        for key, item in value.items():
            child = props.get(key, extra)
            if child is False:
                raise WEMError(f"{path}: unexpected field {key!r}")
            if child is not True:
                _check(item, child, name, f"{path}.{key}")
    elif isinstance(value, list):
        if len(value) < rule.get("minItems", 0) or len(value) > rule.get("maxItems", len(value)):
            raise WEMError(f"{path}: invalid item count {len(value)}")
        if rule.get("uniqueItems") and len(set(map(canonical, value))) != len(value):
            raise WEMError(f"{path}: duplicate items")
        if "items" in rule:
            for i, item in enumerate(value):
                _check(item, rule["items"], name, f"{path}[{i}]")
    elif isinstance(value, str):
        if len(value) < rule.get("minLength", 0):
            raise WEMError(f"{path}: string is too short")
        if "pattern" in rule and re.fullmatch(rule["pattern"], value) is None:
            raise WEMError(f"{path}: invalid identifier or digest")
        if rule.get("format") == "date-time":
            if not TIMESTAMP.fullmatch(value):
                raise WEMError(f"{path}: expected a timestamp with timezone")
            try:
                datetime.datetime.fromisoformat(value.upper().replace("Z", "+00:00"))
            except ValueError as err:
                raise WEMError(f"{path}: invalid timestamp") from err
    elif type(value) is int and not rule.get("minimum", value) <= value <= rule.get("maximum", value):
        raise WEMError(f"{path}: number out of range")
    for condition in rule.get("allOf", ()):
        _check(value, condition, name, path)
    if "anyOf" in rule and not any(_matches(value, option, name, path) for option in rule["anyOf"]):
        raise WEMError(f"{path}: incompatible value")
    if "not" in rule and _matches(value, rule["not"], name, path):
        raise WEMError(f"{path}: invalid field combination")
    if "if" in rule:
        branch = "then" if _matches(value, rule["if"], name, path) else "else"
        if branch in rule:
            _check(value, rule[branch], name, path)


def check_structure(data):
    if not isinstance(data, dict):
        raise WEMError("expected a WEM JSON object")
    kind = data.get("kind")
    if kind == "wem.scan":
        name, key = SCAN, "schemaVersion"
    elif kind == "wem.analysis":
        name, key = ANALYSIS, "analysisVersion"
    else:
        raise WEMError(f"unsupported-kind: {kind!r}")
    if data.get(key) != "1.0":
        raise WEMError(f"unsupported-version: {key}={data.get(key)!r}, supported '1.0'")
    _check(data, _schema(name), name, "$")
