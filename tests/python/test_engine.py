import contextlib
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipapp
from copy import deepcopy
from html.parser import HTMLParser
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))

from wem.cli import main
from wem.io import Input, WEMError, canonical, read_input, write_atomic
from wem.merge import merge
from wem.normalize import normalize
from wem.report import report
from wem.summary import summary
from wem.validation import validate


SCAN = ROOT / "contracts/fixtures/shared-script.scan.json"
ANALYSIS = ROOT / "contracts/fixtures/shared-script.analysis.json"
TEMPLATE = '<html><script type="application/json">__WEM_EMBEDDED_DATA__</script></html>'


def sample(data, name="sample.json"):
    raw = canonical(data).encode("utf-8")
    return Input(Path(name), data, hashlib.sha256(raw).hexdigest(), len(raw))


class EmbeddedData(HTMLParser):
    def __init__(self):
        super().__init__()
        self.active = False
        self.parts = []
        self.elements = []

    def handle_starttag(self, tag, attrs):
        self.elements.append(tag)
        self.active = tag == "script" and dict(attrs).get("type") == "application/json"

    def handle_endtag(self, tag):
        if tag == "script":
            self.active = False

    def handle_data(self, data):
        if self.active:
            self.parts.append(data)


class EngineTests(unittest.TestCase):
    def setUp(self):
        self.input = read_input(SCAN, 1024 * 1024)
        self.scan = self.input.data
        self.run = self.scan["runs"][0]

    def test_matches_handwritten_graph_and_source(self):
        validate(self.scan)
        expected = json.loads(ANALYSIS.read_bytes())
        validate(expected)
        out = normalize(self.input, derive=True)
        validate(out)
        for field in ("source", "sourceRuns", "graph", "stats"):
            self.assertEqual(out[field], expected[field])
        direct = normalize(self.input)
        self.assertEqual(len(direct["graph"]["edges"]), 7)
        self.assertFalse(any(edge["derived"] for edge in direct["graph"]["edges"]))
        counts = summary(out)
        self.assertEqual((counts["runs"], counts["evidence"], counts["graph"]["directEdges"]), (1, 7, 7))
        self.assertEqual(self.input.sha256, hashlib.sha256(SCAN.read_bytes()).hexdigest())

    def test_array_order_does_not_change_graph(self):
        original = normalize(self.input, derive=True)["graph"]
        for key in ("sites", "pages", "resources", "endpoints", "evidence", "edges", "urls"):
            self.run[key].reverse()
        self.assertEqual(normalize(sample(self.scan), derive=True)["graph"], original)

    def test_unresolved_target_retains_its_relation_kind_through_masking(self):
        kinds = {"imports": "script", "references_script": "script", "links_to": "page",
                 "has_route": "route", "references_endpoint": "endpoint"}
        for relation, kind in kinds.items():
            with self.subTest(relation=relation):
                data = deepcopy(self.scan)
                run = data["runs"][0]
                candidate = {**run["endpoints"][1], "id": "expression", "referenceKind": kind,
                             "resolution": "unresolved", "resolvedUrl": None, "requestUrl": None,
                             "raw": "dynamicReference", "reason": "unresolved expression"}
                run["endpoints"].append(candidate)
                run["edges"].append({"id": "expression-ref", "type": relation, "actor": "unknown",
                                     "fromId": "page-b", "toId": "expression", "contextPageId": "page-b",
                                     "evidenceIds": ["ev-ref-b"]})
                validate(data)
                for mask in (False, True):
                    out = normalize(sample(data), mask=mask)
                    validate(out)
                    endpoint = out["source"]["runs"][0]["endpoints"][-1]
                    self.assertEqual((endpoint["referenceKind"], endpoint["resolvedUrl"]), (kind, None))
                    unresolved, = [n for n in out["graph"]["nodes"] if n["type"] == "unresolved"]
                    edge, = [e for e in out["graph"]["edges"] if e["targetId"] == unresolved["id"]]
                    self.assertEqual((edge["type"], edge["derived"]), (relation, False))
                if relation in ("links_to", "has_route"):
                    run["pageMap"]["edgeIds"].append("expression-ref")
                    with self.assertRaisesRegex(WEMError, "pageMap"):
                        validate(data)
                    run["pageMap"]["edgeIds"].pop()
                for other in set(kinds.values()) - {kind}:
                    candidate["referenceKind"] = other
                    with self.assertRaises(WEMError):
                        validate(data)
                candidate.pop("referenceKind")
                if kind == "endpoint":
                    validate(data)
                else:
                    with self.assertRaises(WEMError):
                        validate(data)
                    candidate.update(referenceKind=kind, resolution="resolved",
                                     resolvedUrl=run["pages"][0]["url"], requestUrl=run["pages"][0]["url"])
                    with self.assertRaises(WEMError):
                        validate(data)

    def test_concrete_urls_route_groups_and_unresolved_occurrences(self):
        paths = ["/A/17", "/A/18", "/a/17", "/A/17/", "/%41/17",
                 "/A/17?q=x&q=y", "/A/17?q=y&q=x", "/A/17?q=%2F", "/A/17?q=%2f"]
        for index, suffix in enumerate(paths):
            address = "https://fixture.invalid" + suffix
            self.run["endpoints"].append({**self.run["endpoints"][0], "id": f"variant-{index}",
                                          "raw": suffix, "resolvedUrl": address, "requestUrl": address})
        for letter in ("a", "b"):
            self.run["endpoints"].append({**self.run["endpoints"][0], "id": "dynamic-" + letter,
                                          "raw": "path + variable", "contextPageId": "page-" + letter,
                                          "resolvedUrl": None, "requestUrl": None, "resolution": "unresolved",
                                          "reason": "dynamic expression"})
        out = normalize(sample(self.scan), route_groups=True)
        validate(out)
        nodes = out["graph"]["nodes"]
        self.assertEqual(sum(n["type"] == "endpoint" for n in nodes), 2 + len(paths))
        self.assertEqual(sum(n["type"] == "unresolved" for n in nodes), 2)
        group, = [g for g in out["graph"]["groups"] if g["candidate"]]
        self.assertEqual(group["label"], "https://fixture.invalid/A/{id}")
        self.assertGreaterEqual(len(group["memberIds"]), 2)

    def test_merge_deduplication_namespace_and_provenance(self):
        second = deepcopy(self.scan)
        second["runs"][0]["id"] = "second"
        second["runs"][0]["resources"][0]["sha256"] = "f" * 64
        b = sample(second, "second.json")
        out = merge([self.input, b, self.input])
        validate(out)
        self.assertEqual(merge([b, self.input]), out)
        self.assertEqual(merge([sample(out), self.input]), out)
        self.assertEqual(len(out["inputs"]), 2)
        analyzed = normalize(sample(out), derive=True)
        validate(analyzed)
        self.assertEqual(analyzed["stats"]["evidence"], 14)
        self.assertEqual(analyzed["sourceRuns"], [{"runId": "sample", "inputSha256s": [self.input.sha256]},
                                                 {"runId": "second", "inputSha256s": [b.sha256]}])
        script, = [n for n in analyzed["graph"]["nodes"] if n["type"] == "script"]
        self.assertEqual(len(script["sourceRefs"]), 2)
        other_site = sample(json.loads(canonical(second).replace("fixture.invalid", "another.invalid")))
        different_origins = normalize(sample(merge([self.input, other_site])))["graph"]["nodes"]
        self.assertEqual(sum(n["type"] == "site" for n in different_origins), 2)

    def test_merge_distinguishes_real_conflict_from_order(self):
        alternative = deepcopy(self.scan)
        alternative["runs"][0]["edges"].reverse()
        self.assertEqual(len(merge([self.input, sample(alternative)])["runs"]), 1)
        alternative["runs"][0]["coverage"]["limitations"].append("additional observation")
        with self.assertRaisesRegex(WEMError, "conflicting run.*sample"):
            merge([self.input, sample(alternative, "different.json")])

    def test_candidate_needs_both_halves_in_the_same_run(self):
        a, b = deepcopy(self.scan), deepcopy(self.scan)
        b["runs"][0]["id"] = "second"
        for data, remove in ((a, "ref-b"), (b, "load-b")):
            data["runs"][0]["edges"] = [e for e in data["runs"][0]["edges"] if e["id"] != remove]
        out = normalize(sample(merge([sample(a), sample(b)])), derive=True)
        self.assertFalse(any(e["derived"] for e in out["graph"]["edges"]))

    def test_invalid_structure_and_cross_references(self):
        for change in (
            lambda s: s.update(schemaVersion="2.0"),
            lambda s: s["runs"][0].update(pages="oops"),
            lambda s: s["runs"][0]["pages"][0].update(id="site"),
            lambda s: s["runs"][0]["pages"][0].update(siteId="missing"),
            lambda s: s["runs"][0]["pageMap"].update(edgeIds=["ref-a"]),
            lambda s: s["runs"][0]["edges"][4].update(actor="collector"),
            lambda s: s["runs"][0]["edges"][4].update(evidenceIds=["ev-ref-a"]),
            lambda s: s["runs"][0]["edges"][3].update(evidenceIds=["ev-ref-a"]),
            lambda s: s["runs"][0]["evidence"][0].update(status=True),
            lambda s: s["runs"][0]["resources"][0].update(sourceMapEvidenceIds=["missing"]),
            lambda s: s["runs"][0]["evidence"][0].update(sourceMapResourceId="missing"),
        ):
            data = deepcopy(self.scan)
            change(data)
            with self.subTest(change=change.__code__.co_firstlineno), self.assertRaises(WEMError):
                validate(data)
        for edit in ("evidence", "basis", "members", "provenance", "stats"):
            out = normalize(self.input, derive=True)
            candidate = next(e for e in out["graph"]["edges"] if e["derived"])
            if edit == "evidence":
                candidate["evidenceRefs"][0]["id"] = "ev-call-a"
            elif edit == "basis":
                candidate["basisEdgeIds"].pop()
            elif edit == "members":
                out["graph"]["groups"][0]["memberIds"].pop()
            elif edit == "provenance":
                out["sourceRuns"][0]["runId"] = "unknown"
            else:
                out["stats"]["nodes"] += 1
            with self.subTest(edit=edit), self.assertRaises(WEMError):
                validate(out)

    def test_masked_output_is_separate_and_does_not_merge_distinct_urls(self):
        self.run["issues"] = [{"code": "read", "message": "private text"}]
        self.run["settings"]["custom"] = {"private text": "raw"}
        self.run["evidence"][0]["snippet"] = "private text"
        self.scan["extra"] = "private text"
        source_before = deepcopy(self.scan)
        masked = normalize(sample(self.scan), derive=True, mask=True)
        validate(masked)
        serialized = canonical(masked)
        for sensitive in ("fixture.invalid", "private text", "items.json", "tag=B", "script#shared-script"):
            self.assertNotIn(sensitive, serialized)
        self.assertEqual(sum(n["type"] == "endpoint" for n in masked["graph"]["nodes"]), 2)
        self.assertIn("masking", masked["source"]["runs"][0]["provenance"])
        self.assertEqual(self.scan, source_before)

    def test_report_escapes_data_and_keeps_exact_values(self):
        self.run["issues"] = [{"code": "test", "message": "</ScRiPt><img src=x onerror=event>&\u2028한글"}]
        with patch("wem.report.read_resource", return_value=TEMPLATE):
            html = report(self.scan)
        parsed = EmbeddedData()
        parsed.feed(html)
        self.assertEqual(parsed.elements, ["html", "script"])
        self.assertEqual(json.loads("".join(parsed.parts)), self.scan)


class CommandsAndFilesTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name)

    def cli(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main([str(a) for a in args])
        return code, out.getvalue(), err.getvalue()

    def test_cli_commands_use_same_inputs(self):
        merged = self.directory / "merged.json"
        analysis = self.directory / "analysis.json"
        for command in (("validate", SCAN), ("summary", SCAN),
                        ("merge", SCAN, SCAN, "-o", merged), ("normalize", merged, "--derive", "-o", analysis),
                        ("validate", analysis), ("summary", analysis)):
            status, _, err = self.cli(*command)
            self.assertEqual(status, 0, err)
        for command in ("merge", "normalize"):
            status, _, err = self.cli(command, analysis, "-o", self.directory / "unused")
            self.assertEqual(status, 1)
            self.assertIn("requires a wem.scan", err)
        self.assertFalse((self.directory / "unused").exists())

    def test_input_alias_and_partial_write_preserve_files(self):
        path = self.directory / "input.json"
        shutil.copyfile(SCAN, path)
        alias = self.directory / "alias.json"
        os.link(path, alias)
        for target in (path, alias):
            self.assertIn("aliases input", self.cli("normalize", path, "-o", target)[2])
            self.assertEqual(target.read_bytes(), SCAN.read_bytes())
        def interrupted(stream):
            stream.write("partial")
            raise OSError("cancelled")
        with self.assertRaises(OSError):
            write_atomic(alias, interrupted)
        self.assertEqual(alias.read_bytes(), SCAN.read_bytes())
        self.assertEqual(set(self.directory.iterdir()), {alias, path})

    def test_strict_input_limit_and_preserved_output_on_errors(self):
        path = self.directory / "bad.json"
        out = self.directory / "result.json"
        out.write_text("previous")
        for raw in (b'{"kind":1,"kind":2}', b'NaN', b'1e10000', b'"\\ud801"', b'\xff', b'{no}'):
            path.write_bytes(raw)
            status, _, err = self.cli("normalize", path, "-o", out)
            self.assertEqual(status, 1)
            self.assertIn("invalid UTF-8 JSON", err)
            self.assertEqual(out.read_text(), "previous")
        path.write_bytes(b" " * 1048577)
        self.assertIn("input size limit", self.cli("validate", path, "--max-input-mib", 1)[2])

    def test_stdlib_zipapp_reads_its_packaged_report_template(self):
        staging = self.directory / "archive"
        package = staging / "wem"
        shutil.copytree(ROOT / "python/wem", package, ignore=shutil.ignore_patterns("__pycache__"))
        templates = package / "templates"
        templates.mkdir(exist_ok=True)
        for name in ("report.schema.json", "analysis.schema.json"):
            shutil.copyfile(ROOT / "contracts" / name, templates / name)
        # The template is an independent packaging fixture if the UI hasn't been built yet.
        if not (templates / "viewer.html").exists():
            (templates / "viewer.html").write_text(TEMPLATE, encoding="utf-8")
        archive = self.directory / "wem.pyz"
        (staging / "__main__.py").write_text("from wem.cli import main\nraise SystemExit(main())\n")
        zipapp.create_archive(staging, archive)
        output = self.directory / "report.html"
        prefix = [sys.executable, "-I", "-S", "-B", str(archive)]
        process = subprocess.run([*prefix, "report", str(ANALYSIS), "-o", str(output)],
                                 cwd=self.directory, capture_output=True, text=True)
        self.assertEqual(process.returncode, 0, process.stderr)
        parsed = EmbeddedData()
        parsed.feed(output.read_text(encoding="utf-8"))
        self.assertEqual(json.loads("".join(parsed.parts)), json.loads(ANALYSIS.read_bytes()))
        invalid = subprocess.run([*prefix, "normalize", str(ANALYSIS), "-o", str(output)],
                                 cwd=self.directory, capture_output=True, text=True)
        self.assertEqual(invalid.returncode, 1)
        self.assertIn("requires a wem.scan", invalid.stderr)


if __name__ == "__main__":
    unittest.main()
