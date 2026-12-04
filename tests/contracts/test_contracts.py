"""Check the shared contract fixtures independently of collector and CLI builds."""

import hashlib
import inspect
import json
import unittest
from pathlib import Path

try:
    from jsonschema import Draft202012Validator
except ImportError:
    Draft202012Validator = None


CONTRACTS = Path(__file__).resolve().parents[2] / "contracts"
SCAN = CONTRACTS / "fixtures" / "shared-script.scan.json"
ANALYSIS = CONTRACTS / "fixtures" / "shared-script.analysis.json"


def load_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def expected_id(prefix, parts):
    encoded = json.dumps(parts, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return prefix + "-" + hashlib.sha256(encoded).hexdigest()


class SharedScriptFixtureTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.scan = load_json(SCAN)
        cls.analysis = load_json(ANALYSIS)
        cls.source_run, = cls.analysis["source"]["runs"]
        cls.graph = cls.analysis["graph"]

    def test_embedded_source_and_input_fingerprint(self):
        self.assertEqual(self.analysis["source"], self.scan)
        self.assertEqual(self.source_run["provenance"]["kind"], "fixture")
        self.assertEqual(self.analysis["normalization"]["rulesVersion"], "1")
        self.assertEqual(self.analysis["sourceRuns"], [{
            "runId": self.source_run["id"],
            "inputSha256s": [hashlib.sha256(SCAN.read_bytes()).hexdigest()],
        }])
        script = (CONTRACTS.parent / "tests/browser/fixtures/shared-script/shared.js").read_bytes()
        resource, = self.source_run["resources"]
        self.assertEqual(resource["sha256"], hashlib.sha256(script).hexdigest())
        self.assertEqual(resource["byteLength"], len(script))
        source = script.decode("utf-8")
        for item in self.source_run["evidence"]:
            if item["kind"] == "syntax":
                self.assertEqual(item["resourceId"], resource["id"])
                loc = item["locator"]
                line = source.splitlines()[loc["line"] - 1]
                literal = item["raw"].encode("utf-16-le")
                self.assertTrue(source.encode("utf-16-le").startswith(literal, 2 * loc["offset"]))
                self.assertTrue(line.encode("utf-16-le").startswith(literal, 2 * loc["column"]))
                self.assertIn(item["snippet"], line)

    def test_same_script_has_two_document_bases_and_one_application_call(self):
        path = "items.json?tag=B&tag=A&q=%2F"
        endpoints = {item["id"]: item for item in self.source_run["endpoints"]}
        edges = {edge["id"]: edge for edge in self.source_run["edges"]}
        for letter in ("a", "b"):
            with self.subTest(page=letter):
                endpoint = endpoints["ep-" + letter]
                ref = edges["ref-" + letter]
                base = f"https://fixture.invalid/{letter}/"
                self.assertEqual(endpoint["raw"], path)
                self.assertEqual(endpoint["baseUrl"], base)
                self.assertEqual(endpoint["requestUrl"], base + path)
                self.assertEqual(endpoint["resolvedUrl"], base + path)
                self.assertEqual(endpoint["contextPageId"], "page-" + letter)
                self.assertEqual((ref["fromId"], ref["toId"], ref["contextPageId"]),
                                 ("shared", endpoint["id"], endpoint["contextPageId"]))
                self.assertEqual(ref["type"], "references_endpoint")
        calls = [edge for edge in edges.values() if edge["type"] == "invokes_request"]
        self.assertEqual([(e["fromId"], e["toId"], e["actor"]) for e in calls],
                         [("page-a", "ep-a", "application")])
        reads = [edge for edge in edges.values() if edge["type"] == "collector_fetches"]
        self.assertEqual([(e["id"], e["toId"], e["actor"]) for e in reads],
                         [("read-js", "shared", "collector")])

    def test_node_identity_and_group_membership(self):
        nodes = {n["id"]: n for n in self.graph["nodes"]}
        self.assertEqual(len(nodes), len(self.graph["nodes"]))
        for collection, kind, identity in (
            ("sites", "site", "origin"), ("pages", "page", "url"),
            ("resources", "script", "url"), ("endpoints", "endpoint", "requestUrl"),
        ):
            for entity in self.source_run[collection]:
                key = [kind, entity[identity]]
                node = nodes[expected_id("n", key)]
                self.assertEqual(node["identityKey"], key)
                self.assertEqual(node["type"], kind)
                self.assertEqual(node["sourceRefs"], [{"runId": self.source_run["id"], "id": entity["id"]}])
        self.assertEqual(len(nodes), 6)
        group, = self.graph["groups"]
        self.assertEqual(group["id"], expected_id("g", ["origin", "https://fixture.invalid"]))
        self.assertFalse(group["candidate"])
        self.assertEqual(set(group["memberIds"]), {n["id"] for n in nodes.values() if n["type"] != "site"})

    def test_graph_edges_lead_back_to_embedded_evidence(self):
        nodes = {n["sourceRefs"][0]["id"]: n["id"] for n in self.graph["nodes"]}
        originals = {e["id"]: e for e in self.source_run["edges"]}
        evidence = {e["id"]: e for e in self.source_run["evidence"]}
        direct_ids = {}
        candidates = []
        for edge in self.graph["edges"]:
            key = [edge[k] for k in ("type", "sourceId", "targetId", "contextPageId", "actor")]
            if edge["derived"]:
                key.extend([edge["derivationRule"], *sorted(edge["basisEdgeIds"])])
                candidates.append(edge)
            else:
                ref, = edge["sourceEdgeRefs"]
                self.assertEqual(ref["runId"], self.source_run["id"])
                raw = originals[ref["id"]]
                direct_ids[ref["id"]] = edge["id"]
                self.assertEqual(key, [raw["type"], nodes[raw["fromId"]], nodes[raw["toId"]],
                                       nodes[raw["contextPageId"]], raw["actor"]])
                self.assertEqual(edge["evidenceRefs"], [{"runId": self.source_run["id"], "id": i}
                                                       for i in raw["evidenceIds"]])
            self.assertEqual(edge["id"], expected_id("e", key))
            for ref in edge["evidenceRefs"]:
                self.assertEqual(ref["runId"], self.source_run["id"])
                self.assertIn(ref["id"], evidence)
        self.assertEqual(set(direct_ids), set(originals))
        self.assertEqual(len(self.graph["edges"]), len(originals) + 1)
        candidate, = candidates
        self.assertEqual((candidate["type"], candidate["sourceId"], candidate["targetId"],
                          candidate["contextPageId"], candidate["actor"]),
                         ("page_endpoint_candidate", nodes["page-b"], nodes["ep-b"], nodes["page-b"], "unknown"))
        self.assertEqual(candidate["derivationRule"], "page-script-endpoint/v1")
        self.assertEqual(set(candidate["basisEdgeIds"]), {direct_ids["ref-b"], direct_ids["load-b"]})
        self.assertEqual(candidate["sourceEdgeRefs"], [])
        self.assertEqual({r["id"] for r in candidate["evidenceRefs"]}, {"ev-load-b", "ev-ref-b"})


@unittest.skipUnless(Draft202012Validator, "optional development dependency jsonschema (Draft 2020-12)")
class SchemaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        schemas = [load_json(CONTRACTS / name) for name in ("report.schema.json", "analysis.schema.json")]
        by_uri = {s["$id"]: s for s in schemas}
        if "registry" in inspect.signature(Draft202012Validator).parameters:
            from referencing import Registry, Resource
            registry = Registry().with_resources((uri, Resource.from_contents(s)) for uri, s in by_uri.items())
            options = [{"registry": registry} for _ in schemas]
        else:
            from jsonschema import RefResolver

            options = [{"resolver": RefResolver.from_schema(s, store=by_uri)} for s in schemas]
        for schema in schemas:
            Draft202012Validator.check_schema(schema)
        cls.scan, cls.analysis = (Draft202012Validator(s, **kw) for s, kw in zip(schemas, options))

    def test_both_fixtures_match_their_schema(self):
        self.scan.validate(load_json(SCAN))
        self.analysis.validate(load_json(ANALYSIS))

    def test_browser_and_cli_examples_against_the_published_schemas(self):
        examples = CONTRACTS.parent / "examples"
        path = examples / "example-scan.json"
        raw = load_json(path)
        analysis = load_json(examples / "example-analysis.json")
        self.scan.validate(raw)
        self.analysis.validate(analysis)
        self.assertTrue(all(r["provenance"]["kind"] == "browser" for r in raw["runs"]))
        self.assertEqual(analysis["source"], raw)
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        self.assertTrue(all(digest in r["inputSha256s"] for r in analysis["sourceRuns"]))

    def test_versions_actors_and_derived_basis(self):
        scan = load_json(SCAN)
        analysis = load_json(ANALYSIS)
        self.assertFalse(self.scan.is_valid({**scan, "schemaVersion": "2.0"}))
        self.assertFalse(self.analysis.is_valid({**analysis, "analysisVersion": "2.0"}))
        endpoint = scan["runs"][0]["endpoints"][0]
        endpoint["referenceKind"] = "script"
        self.assertFalse(self.scan.is_valid(scan))
        del endpoint["referenceKind"]
        call = next(edge for edge in scan["runs"][0]["edges"] if edge["type"] == "invokes_request")
        call["actor"] = "collector"
        self.assertFalse(self.scan.is_valid(scan))
        candidate = next(edge for edge in analysis["graph"]["edges"] if edge["derived"])
        candidate["basisEdgeIds"] = []
        self.assertFalse(self.analysis.is_valid(analysis))
