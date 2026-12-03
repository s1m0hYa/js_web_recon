"""Build a timestamp-stable Python zip application using the standard library."""
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import os


def write_entry(archive, name, data):
    entry = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
    entry.external_attr = 0o100644 << 16
    entry.compress_type = ZIP_DEFLATED
    archive.writestr(entry, data)


def build():
    root = Path(__file__).resolve().parents[1]
    pkg = root / "python" / "wem"
    out = root / "dist" / "wem.pyz"
    out.parent.mkdir(exist_ok=True)
    with NamedTemporaryFile(dir=out.parent, delete=False) as tmp:
        staging = Path(tmp.name)
    try:
        with ZipFile(staging, "w") as archive:
            write_entry(archive, "__main__.py", b"from wem.cli import main\nraise SystemExit(main())\n")
            for path in sorted(pkg.glob("*.py")):
                write_entry(archive, "wem/" + path.name, path.read_bytes())
            for name in ("report.schema.json", "analysis.schema.json", "viewer.html"):
                write_entry(archive, "wem/templates/" + name, (pkg / "templates" / name).read_bytes())
        staging.chmod(0o644)
        os.replace(staging, out)
    finally:
        staging.unlink(missing_ok=True)


if __name__ == "__main__":
    build()
