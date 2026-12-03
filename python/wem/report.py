"""Embed data in the same offline viewer distributed as a standalone file."""

import json
import re

from .io import WEMError, read_resource

MARKER = re.compile(
    r"""(<script\b(?=[^>]*\s+type\s*=\s*["']application/json["'])[^>]*>\s*)"""
    r"""__WEM_EMBEDDED_DATA__(?=\s*</script\s*>)""", re.IGNORECASE,
)


def report(data):
    template = read_resource("viewer.html", 16 * 1024 * 1024)
    payload = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    for char, escaped in (("<", "\\u003c"), (">", "\\u003e"), ("&", "\\u0026"),
                          ("\u2028", "\\u2028"), ("\u2029", "\\u2029")):
        payload = payload.replace(char, escaped)
    result, count = MARKER.subn(lambda m: m[1] + payload, template)
    if count != 1:
        raise WEMError(f"viewer template must contain one embedded JSON marker; found {count}")
    return result
