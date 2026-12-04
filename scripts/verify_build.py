"""Rebuild from editable inputs and the npm lock in a clean temporary directory."""
import argparse
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--offline", action="store_true", help="use the previously populated development npm cache")
    args = parser.parse_args()
    result = {"offlineNpm": args.offline, "files": {}}
    with TemporaryDirectory(prefix="wem-rebuild-") as temp:
        tree = Path(temp)
        for name in ("src", "contracts", "python", "scripts"):
            shutil.copytree(ROOT / name, tree / name, ignore=shutil.ignore_patterns("templates", "__pycache__"))
        for name in ("package.json", "package-lock.json"):
            shutil.copy2(ROOT / name, tree / name)
        cmd = ["npm", "ci", "--no-fund", "--no-audit"]
        if args.offline:
            cmd.append("--offline")
        subprocess.run(cmd, cwd=tree, check=True)
        subprocess.run(["npm", "run", "build"], cwd=tree, check=True)
        for path in ("dist/endpoint-mapper.console.js", "dist/wem-viewer.html", "dist/wem.pyz",
                     "python/wem/templates/viewer.html", "THIRD_PARTY_NOTICES"):
            actual = (tree / path).read_bytes()
            if actual != (ROOT / path).read_bytes():
                raise SystemExit(f"Rebuild differs: {path}")
            result["files"][path] = hashlib.sha256(actual).hexdigest()
    result.update(outcome="passed", node=subprocess.check_output(["node", "--version"], text=True).strip(),
                  npm=subprocess.check_output(["npm", "--version"], text=True).strip(), python=sys.version.split()[0])
    out = ROOT / "test-results" / "build.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print("Clean rebuild matched", len(result["files"]), "files byte for byte.")


if __name__ == "__main__":
    main()
