"""Write portable and source ZIPs from allowed paths; verify every archived byte."""
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile
import json
import os

from build_zipapp import write_entry


ROOT = Path(__file__).resolve().parents[1]
RELEASE = ROOT / "release"
VERSION = json.loads((ROOT / "package.json").read_bytes())["version"]


def files_in(directories):
    paths = set()
    for name in directories:
        for path in (ROOT / name).rglob("*"):
            if path.is_file() and "__pycache__" not in path.parts and not path.name.endswith((".pyc", ".tmp")):
                paths.add(path.relative_to(ROOT).as_posix())
    return paths


def archive(flavor, files):
    target = RELEASE / f"wem-v{VERSION}-{flavor}.zip"
    with NamedTemporaryFile(dir=RELEASE, delete=False) as temp:
        stage = Path(temp.name)
    try:
        with ZipFile(stage, "w") as out:
            for name in sorted(files):
                write_entry(out, name, (ROOT / name).read_bytes())
        with ZipFile(stage) as check:
            if check.testzip() or set(check.namelist()) != files:
                raise ValueError(f"incomplete release: {flavor}")
            for name in files:
                if check.read(name) != (ROOT / name).read_bytes():
                    raise ValueError(f"file changed while packaging: {name}")
        stage.chmod(0o644)
        os.replace(stage, target)
    finally:
        stage.unlink(missing_ok=True)
    return target


def main():
    RELEASE.mkdir(exist_ok=True)
    portable = {
        "README.ko.md", "THIRD_PARTY_NOTICES", "dist/wem.pyz", "dist/wem-viewer.html",
        "dist/endpoint-mapper.console.js", "examples/example-scan.json",
        "examples/example-analysis.json", "examples/example-report.html",
        "docs/design.md", "docs/normalization.md", "docs/validation.md", "docs/modify-guide.md",
        "docs/architecture.md", "docs/reference-audit.md",
    } | files_in(["docs/screenshots", "docs/verification"])
    source = portable | {
        ".gitignore", "package.json", "package-lock.json", "AGENTS.md", "GOAL.md",
        "PLAN.md", "PROGRESS.md", "README_START_HERE.txt", "WEM_BUILD_BRIEF.txt",
        "WEM_GRAPH_UPDATE.txt", "WEM_START_GOAL.txt", "WEM_RESUME_GOAL.txt",
    } | files_in(["src", "python/wem", "scripts", "tests", "contracts", "docs"])
    archives = [archive("portable", portable), archive("source", source)]
    lines = [f"{sha256(path.read_bytes()).hexdigest()}  {path.name}" for path in archives]
    with NamedTemporaryFile(dir=RELEASE, mode="w", encoding="ascii", delete=False) as f:
        f.write("\n".join(lines) + "\n")
    os.chmod(f.name, 0o644)
    os.replace(f.name, RELEASE / "SHA256SUMS")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
