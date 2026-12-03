"""Bounded local inputs, package resources and atomic UTF-8 outputs."""

import hashlib
import json
import math
import os
import tempfile
from dataclasses import dataclass
from importlib import resources
from pathlib import Path


class WEMError(ValueError):
    """An input, contract, or packaging error suitable for CLI diagnostics."""


@dataclass
class Input:
    path: Path
    data: dict
    sha256: str
    size: int


def canonical(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, sort_keys=True, separators=(",", ":"))


def digest(value):
    return hashlib.sha256(canonical(value).encode("utf-8")).hexdigest()


def _object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise WEMError(f"duplicate JSON key {key!r}")
        result[key] = value
    return result


def _number(text):
    value = float(text)
    if not math.isfinite(value):
        raise WEMError(f"invalid or out-of-range JSON number {text}")
    return value


def read_input(path, limit):
    path = Path(path)
    with path.open("rb") as stream:
        raw = stream.read(limit + 1)
    if len(raw) > limit:
        raise WEMError(f"{path}: input size limit exceeded")
    try:
        data = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=_object,
                          parse_float=_number, parse_constant=_number)
        # The JSON decoder accepts isolated escaped surrogate code units.
        if b"\\u" in raw:
            canonical(data).encode("utf-8")
    except (ValueError, UnicodeError, RecursionError) as err:
        raise WEMError(f"{path}: invalid UTF-8 JSON ({err})") from err
    return Input(path, data, hashlib.sha256(raw).hexdigest(), len(raw))


def read_resource(name, limit):
    resource = resources.files("wem").joinpath("templates").joinpath(name)
    if not resource.is_file() and name.endswith(".schema.json"):
        # A source checkout can validate before the first viewer build.
        resource = Path(__file__).resolve().parents[2] / "contracts" / name
    if not resource.is_file():
        raise WEMError(f"missing packaged resource templates/{name}; rebuild the WEM distribution")
    with resource.open("rb") as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise WEMError(f"packaged resource {name} exceeds its size limit")
    return data.decode("utf-8")


def check_output(output, inputs):
    output = Path(output)
    for path in map(Path, inputs):
        if output.resolve() == path.resolve() or (output.exists() and path.exists() and output.samefile(path)):
            raise WEMError(f"output aliases input: {path}")


def write_atomic(path, write):
    path = Path(path)
    temp_path = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="\n",
                                         dir=str(path.parent), delete=False) as output:
            temp_path = Path(output.name)
            write(output)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temp_path, path)
    finally:
        if temp_path:
            temp_path.unlink(missing_ok=True)


def write_json(path, value):
    def serialize(out):
        json.dump(value, out, ensure_ascii=False, allow_nan=False, indent=2)
        out.write("\n")

    write_atomic(path, serialize)
