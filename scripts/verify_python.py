"""Exercise the documented source and zipapp interfaces against the captured Chromium example."""

import copy
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
SCAN = ROOT / 'examples/example-scan.json'
ANALYSIS = ROOT / 'examples/example-analysis.json'
HTML = ROOT / 'examples/example-report.html'
PYZ = ROOT / 'dist/wem.pyz'
VIEWER = ROOT / 'dist/wem-viewer.html'
LOG = ROOT / 'test-results/python.json'
ENTITY_FIELDS = ('sites', 'pages', 'resources', 'endpoints')
RULE_OPTIONS = ('--derive', '--route-groups')
TITLES = {
    16: 'Version, JSON structure and evidence references',
    17: 'Actual scan commands, independent analysis and embedded HTML',
    18: 'Disjoint runs, overlapping local IDs, duplicates and conflicting inputs',
    19: 'Original bytes, separate masked output and protected destinations',
    20: 'Source and isolated zipapp with bundled templates',
    27: 'Order-independent semantic graph, identity and input file bytes',
    28: 'Distinct concrete query spellings and trailing slashes',
    29: 'Shared script, execution-document base and observed calls',
    30: 'Multiple locations, cross-run provenance and distinct request counts',
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def file_sha(path):
    return sha(path.read_bytes())


def digest(value):
    encoded = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)
    return sha(encoded.encode('utf-8'))


def load(path):
    return json.loads(path.read_bytes())


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    return path


def utc():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


class EmbeddedJSON(HTMLParser):
    """Read the viewer's data element the way an HTML tokenizer delimits a script element."""

    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.count = 0
        self.active = False
        self.parts = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'script' and attrs.get('id') == 'wem-data' and attrs.get('type') == 'application/json':
            self.count += 1
            self.active = True

    def handle_data(self, data):
        if self.active:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag == 'script':
            self.active = False

    @classmethod
    def read(cls, path):
        parser = cls()
        parser.feed(path.read_text(encoding='utf-8'))
        parser.close()
        require(parser.count == 1 and not parser.active, f'{path.name}: incomplete or ambiguous data element')
        return json.loads(''.join(parser.parts))


def refs(rows):
    return {(row['runId'], row['id']) for row in rows}


def graph_checks(analysis):
    """Look up stored references independently of the Python engine's own validation code."""
    graph = analysis['graph']
    raw_edges, evidence, entities = {}, {}, set()
    for run in analysis['source']['runs']:
        rid = run['id']
        entities.update((rid, row['id']) for field in ENTITY_FIELDS for row in run[field])
        raw_edges.update({(rid, row['id']): row for row in run['edges']})
        evidence.update({(rid, row['id']): row for row in run['evidence']})
    node_by_ref = {}
    nodes = {node['id'] for node in graph['nodes']}
    require(len(nodes) == len(graph['nodes']), 'graph reuses a node ID')
    for node in graph['nodes']:
        require(node['id'] == 'n-' + digest(node['identityKey']), 'graph node ID differs from its identity key')
        for ref in refs(node['sourceRefs']):
            require(ref not in node_by_ref, f'duplicate assignment of a source entity {ref}')
            node_by_ref[ref] = node['id']
    require(set(node_by_ref) == entities, 'graph coverage of original entities differs')
    edges = {row['id']: row for row in graph['edges']}
    require(len(edges) == len(graph['edges']), 'graph reuses an edge ID')
    used_raw, reachable = set(), set()
    for edge in graph['edges']:
        key = [edge[k] for k in ('type', 'sourceId', 'targetId', 'contextPageId', 'actor')]
        if edge['derived']:
            key.extend([edge['derivationRule'], *sorted(edge['basisEdgeIds'])])
        require(edge['id'] == 'e-' + digest(key), 'graph edge ID differs from its relation key')
        ids = refs(edge['evidenceRefs'])
        require(ids and ids <= evidence.keys(), f"missing evidence for {edge['id']}")
        reachable.update(ids)
        if edge['derived']:
            basis = [edges[key] for key in edge['basisEdgeIds']]
            require(basis and edge['derivationRule'] and edge['type'] == 'page_endpoint_candidate',
                    'derived edge has no documented basis')
            require(all(not row['derived'] for row in basis), 'derived basis includes another display candidate')
            require(ids == set().union(*(refs(row['evidenceRefs']) for row in basis)), 'derived evidence differs from its basis')
            continue
        originals = refs(edge['sourceEdgeRefs'])
        require(originals and used_raw.isdisjoint(originals), 'direct edge loses or repeats a source relation')
        used_raw.update(originals)
        expected = set()
        for ref in originals:
            raw, rid = raw_edges[ref], ref[0]
            expected.update((rid, key) for key in raw['evidenceIds'])
            metadata = (raw['type'], raw['actor'], node_by_ref[(rid, raw['fromId'])], node_by_ref[(rid, raw['toId'])],
                        node_by_ref[(rid, raw['contextPageId'])] if raw['contextPageId'] is not None else None)
            actual = tuple(edge[key] for key in ('type', 'actor', 'sourceId', 'targetId', 'contextPageId'))
            require(metadata == actual, f'changed relation or page context for {ref}')
        require(ids == expected, 'direct evidence differs from original relations')
    require(used_raw == raw_edges.keys(), 'some direct relations lack a graph edge')
    for group in graph['groups']:
        require(set(group['memberIds']) <= nodes, 'dangling display group member')
    return node_by_ref, {'storedEvidence': len(evidence), 'edgeReachableEvidence': len(reachable),
                         'sourceRelations': len(used_raw), 'semanticGraphSha256': digest(graph)}


def fixture_inputs(folder, scan):
    run = scan['runs'][0]
    peer = copy.deepcopy(run)
    peer['id'] = 'qa-peer-' + run['id']
    peer['provenance'] = {'kind': 'fixture', 'basedOnRun': run['id'],
                          'description': 'Synthetic verification copy using the same local record IDs.'}
    origin = 'https://companion.invalid'
    peer['sites'].append({'id': 'qa-extra-site', 'origin': origin, 'ip': None})
    peer['pages'].append({'id': 'qa-extra-page', 'siteId': 'qa-extra-site', 'url': origin+'/a/',
                          'baseUrl': origin+'/a/', 'kind': 'document'})
    peer['pageMap']['pageIds'].append('qa-extra-page')
    peer['urls'].append(origin+'/a/')
    peer['coverage']['counts'].update(sites=len(peer['sites']), pages=len(peer['pages']))
    files = {'peer': save(folder/'peer.json', {'kind': 'wem.scan', 'schemaVersion': '1.0', 'runs': [peer]})}

    shuffled = copy.deepcopy(scan)
    for row in shuffled['runs']:
        for field in (*ENTITY_FIELDS, 'evidence', 'edges', 'urls'):
            row[field].reverse()
        for edge in row['edges']:
            edge['evidenceIds'].reverse()
        for field in ('pageIds', 'edgeIds'):
            row['pageMap'][field].reverse()
    shuffled['runs'].reverse()
    files['shuffled'] = save(folder/'permuted.json', shuffled)
    conflict = copy.deepcopy(scan)
    conflict['runs'][0]['stopReason'] = 'synthetic-conflict'
    files['conflict'] = save(folder/'conflict.json', conflict)
    invalid = copy.deepcopy(scan)
    invalid['runs'][0]['edges'][0]['evidenceIds'] = ['qa-absent-evidence']
    files['invalid'] = save(folder/'dangling.json', invalid)
    files['version'] = save(folder/'future.json', {**scan, 'schemaVersion': '2.0'})
    files['structure'] = save(folder/'wrong-type.json', {**scan, 'runs': {}})
    files['malformed'] = folder/'broken.json'
    files['malformed'].write_bytes(b'{"kind": ')
    return files


class CLI:
    def __init__(self, mode, folder, temp, commands):
        self.mode, self.folder, self.temp, self.commands = mode, folder, temp, commands
        if mode == 'source':
            self.cwd = ROOT/'python'
            # -m needs the package parent in the module search path. Ignore site packages and PYTHON* settings.
            self.argv = [sys.executable, '-X', 'utf8', '-E', '-s', '-S', '-B', '-m', 'wem']
        else:
            self.cwd = folder/'isolated'
            self.cwd.mkdir()
            self.archive = self.cwd/PYZ.name
            shutil.copyfile(PYZ, self.archive)
            require(file_sha(self.archive) == file_sha(PYZ), 'copied archive differs')
            self.argv = [sys.executable, '-X', 'utf8', '-I', '-S', '-B', str(self.archive)]

    def display(self, value):
        return str(value).replace(str(self.temp), '$WORK').replace(str(ROOT), '$ROOT')

    def run(self, *args, error=None):
        argv = self.argv + [str(arg) for arg in args]
        proc = subprocess.run(argv, cwd=self.cwd, capture_output=True, timeout=60)
        stdout, stderr = proc.stdout.decode('utf-8'), proc.stderr.decode('utf-8')
        self.commands.append({'cwd': self.display(self.cwd), 'argv': [self.display(arg) for arg in argv],
                              'exitCode': proc.returncode, 'stdoutBytes': len(proc.stdout),
                              'stderr': self.display(stderr.strip())})
        if error is None:
            require(proc.returncode == 0 and not stderr, f'{self.mode} {args[0]} failed: {stderr.strip()}')
        else:
            require(proc.returncode != 0 and not stdout and error.lower() in stderr.lower(),
                    f'{self.mode} {args[0]} expected failure {error!r}, got {proc.returncode}: {stderr.strip()}')
        return stdout

    def output(self, name, command, *args):
        path = self.folder/name
        self.run(command, *args, '-o', path)
        return path


def exercise(cli, tests, scan, reference, inputs):
    mode = cli.mode
    run, = scan['runs']
    rid, peer_id = run['id'], 'qa-peer-' + run['id']
    origin = urlsplit(run['seedUrl'])
    origin = origin.scheme + '://' + origin.netloc
    input_sha = file_sha(SCAN)

    def record(number, observations):
        tests[number]['observations'][mode] = observations

    for path, kind in ((SCAN, 'wem.scan'), (ANALYSIS, 'wem.analysis')):
        require(cli.run('validate', path).strip() == 'OK ' + kind + ' 1.0', 'unexpected validate output')
    cli.run('validate', inputs['version'], error='unsupported-version')
    cli.run('validate', inputs['invalid'], error='qa-absent-evidence')
    cli.run('validate', inputs['structure'], error='expected array')
    cli.run('validate', inputs['malformed'], error='invalid UTF-8 JSON')
    summary = json.loads(cli.run('summary', SCAN))
    summary_analysis = json.loads(cli.run('summary', ANALYSIS))
    require(all(summary[k] == len(run[k]) for k in (*ENTITY_FIELDS, 'edges', 'evidence', 'issues')), 'raw counts differ')
    require(summary_analysis['graph']['edges'] == len(reference['graph']['edges']), 'analysis summary differs')
    node_ids, evidence_metrics = graph_checks(reference)
    record(16, {**evidence_metrics, 'validKinds': [summary['kind'], summary_analysis['kind']],
                'rejected': ['unsupported-version', 'dangling-evidence', 'wrong-array-type', 'malformed-json']})

    normalized = load(cli.output('actual.analysis.json', 'normalize', SCAN, *RULE_OPTIONS))
    require(normalized['source'] == scan, 'normalization altered embedded source')
    require(normalized['graph'] == reference['graph'], 'semantic graph differs from published analysis')
    require(normalized['sourceRuns'] == [{'runId': rid, 'inputSha256s': [input_sha]}], 'input digest provenance differs')
    cli.run('validate', cli.folder/'actual.analysis.json')
    html_scan = cli.output('raw-report.html', 'report', SCAN)
    html_analysis = cli.output('analysis-report.html', 'report', ANALYSIS)
    require(EmbeddedJSON.read(html_scan) == scan and EmbeddedJSON.read(html_analysis) == reference,
            'HTML data element failed to round trip')
    require(html_analysis.read_bytes() == HTML.read_bytes(), 'HTML differs from report shipped with these exact data')
    record(17, {'rawSummary': summary, 'analysisStats': normalized['stats'], 'embeddedScanReportSha256': file_sha(html_scan),
                'embeddedAnalysisReportSha256': file_sha(html_analysis), 'embeddedEvidence': len(run['evidence']),
                'sourceRun': normalized['sourceRuns'][0]})

    dup = load(cli.output('duplicate.json', 'merge', SCAN, SCAN))
    require(len(dup['runs']) == 1 and len(dup['runs'][0]['evidence']) == len(run['evidence']), 'same run duplicated')
    joined_path = cli.output('joined.json', 'merge', inputs['peer'], SCAN, SCAN)
    joined = load(joined_path)
    again = cli.output('again.json', 'merge', SCAN, joined_path, inputs['peer'])
    require(joined_path.read_bytes() == again.read_bytes(), 'merge is not idempotent')
    require({row['id'] for row in joined['runs']} == {rid, peer_id}, 'missing independent run')
    require({(row['sha256'], tuple(row['runIds'])) for row in joined['inputs']} ==
            {(input_sha, (rid,)), (file_sha(inputs['peer']), (peer_id,))}, 'wrong merged provenance')
    joined_analysis = load(cli.output('joined.analysis.json', 'normalize', joined_path, *RULE_OPTIONS))
    require({s['runId']: s['inputSha256s'] for s in joined_analysis['sourceRuns']} ==
            {rid: [input_sha], peer_id: [file_sha(inputs['peer'])]}, 'normalized merge lost an original input digest')
    joined_nodes, joined_metrics = graph_checks(joined_analysis)
    a = next(p for p in run['pages'] if p['url'] == origin+'/a/')
    require(joined_nodes[(rid, a['id'])] != joined_nodes[(peer_id, 'qa-extra-page')], 'distinct origins collapsed')
    stored_ids = [{e['id'] for e in row['evidence']} for row in joined['runs']]
    require(len(stored_ids[0] & stored_ids[1]) == len(run['evidence']), 'companion no longer tests reused evidence IDs')
    protected = cli.folder/'existing-output'
    protected.write_bytes(b'existing verification output\n')
    protected_sha = file_sha(protected)
    cli.run('merge', SCAN, inputs['conflict'], '-o', protected, error='conflicting run')
    require(file_sha(protected) == protected_sha, 'conflict replaced existing output')
    cli.run('merge', ANALYSIS, '-o', protected, error='requires a wem.scan')
    require(file_sha(protected) == protected_sha, 'unsupported input replaced existing output')
    cli.run('normalize', ANALYSIS, '-o', protected, error='requires a wem.scan')
    require(file_sha(protected) == protected_sha, 'second normalization replaced existing output')
    record(18, {'runsAfterRepeatedInput': 1, 'runsWithCompanion': len(joined['runs']),
                'overlappingLocalEvidenceIds': len(stored_ids[0] & stored_ids[1]), 'mergeSha256': file_sha(joined_path),
                'repeatMergeSha256': file_sha(again), 'inputDigests': joined['inputs'], 'conflictSentinelSha256': protected_sha})

    inplace = cli.folder/'inplace-scan.json'
    shutil.copyfile(SCAN, inplace)
    cli.run('normalize', inplace, '-o', inplace, error='output aliases input')
    require(file_sha(inplace) == input_sha, 'in-place attempt modified its input')
    masked_path = cli.output('masked.analysis.json', 'normalize', SCAN, *RULE_OPTIONS, '--mask')
    cli.run('validate', masked_path)
    masked = load(masked_path)
    graph_checks(masked)
    masked_run, = masked['source']['runs']
    addresses = {e['requestUrl'] for e in run['endpoints'] if e['resolution'] == 'resolved'}
    hidden = {e['requestUrl'] for e in masked_run['endpoints'] if e['resolution'] == 'resolved'}
    require(masked_run['id'] != rid and masked_run['provenance'].get('masking'), 'missing masking identity')
    require(len(hidden) == len(addresses) and hidden.isdisjoint(addresses), 'concrete addresses collapse or leak')
    require(origin not in json.dumps(masked['source'], ensure_ascii=False), 'original origin in masked source')
    require(len(masked_run['evidence']) == len(run['evidence']) and all(e.get('snippet') is None for e in masked_run['evidence']),
            'masked evidence count or snippets differ')
    record(19, {'originalSha256': input_sha, 'afterInplaceRejectionSha256': file_sha(inplace), 'policy': masked_run['provenance']['masking'],
                'maskedRunId': masked_run['id'], 'maskedAddresses': len(hidden), 'originalAddresses': len(addresses),
                'originalAddressOverlap': 0, 'maskedSemanticGraphSha256': digest(masked['graph'])})

    if mode == 'zipapp':
        require(list(cli.cwd.iterdir()) == [cli.archive], 'zipapp has adjacent resource files')
        with zipfile.ZipFile(cli.archive) as archive:
            require(archive.testzip() is None, 'corrupt zipapp entry')
            template = archive.read('wem/templates/viewer.html')
            require(sha(template) == file_sha(VIEWER), 'packaged viewer differs from distribution')
            for name in ['report.schema.json', 'analysis.schema.json']:
                require(archive.read('wem/templates/'+name) == (ROOT/'contracts'/name).read_bytes(), 'packaged schema mismatch')
    else:
        template = (ROOT/'python/wem/templates/viewer.html').read_bytes()
        require(sha(template) == file_sha(VIEWER), 'source template differs from distribution')
    record(20, {'commands': ['validate', 'summary', 'merge', 'normalize', 'report'], 'python': sys.version.split()[0],
                'sitePackagesDisabled': True, 'viewerTemplateSha256': sha(template),
                'entry': cli.display(cli.argv[-1]), 'resourcesReadFrom': 'isolated zipapp' if mode == 'zipapp' else 'source package'})

    permuted = load(cli.output('permuted.analysis.json', 'normalize', inputs['shuffled'], *RULE_OPTIONS))
    require(permuted['source'] == load(inputs['shuffled']), 'permuted input content changed')
    require(permuted['graph'] == normalized['graph'], 'order changed graph IDs, edges, groups or evidence references')
    require(permuted['normalization']['inputSha256'] == file_sha(inputs['shuffled']) != input_sha, 'wrong new source digest')
    record(27, {'originalInputSha256': input_sha, 'reorderedInputSha256': file_sha(inputs['shuffled']),
                'bothSemanticGraphSha256': digest(permuted['graph']), 'sourceEntityRefs': len(node_ids),
                'semanticNodeCount': len(permuted['graph']['nodes']), 'semanticEdges': len(permuted['graph']['edges'])})

    paths = ['/concrete?key=B&key=A&q=%2F', '/concrete?key=A&key=B&q=%2F', '/concrete?key=B&key=A&q=%2f',
             '/unique-segment', '/unique-segment/']
    concrete = {}
    for path in paths:
        source = next(ep for ep in run['endpoints'] if ep['requestUrl'] == origin+path)
        concrete[path] = node_ids[(rid, source['id'])]
    require(len(set(concrete.values())) == len(paths), 'concrete query or path variants merged')
    record(28, {'concretePathToGraphId': concrete, 'distinctNodes': len(concrete)})

    pages = {p['url']: p['id'] for p in run['pages']}
    shared = next(s['id'] for s in run['resources'] if s['kind'] == 'script' and s['url'] == origin+'/shared.js')
    contexts = {}
    for directory in ('a', 'b'):
        page_id = pages[origin+'/'+directory+'/']
        address = origin+'/'+directory+'/items.json?tag=B&tag=A&q=%2F'
        candidates = {e['id'] for e in run['endpoints'] if e['requestUrl'] == address}
        static = [e for e in run['edges'] if e['fromId'] == shared and e['contextPageId'] == page_id
                  and e['type'] == 'references_endpoint' and e['toId'] in candidates]
        require(static, 'shared script lost document-specific evidence for '+directory)
        endpoint_nodes = {node_ids[(rid, key)] for key in candidates}
        app_calls = [e for e in normalized['graph']['edges'] if e['type'] == 'invokes_request' and not e['derived']
                     and e['contextPageId'] == node_ids[(rid, page_id)] and e['targetId'] in endpoint_nodes]
        require(len(app_calls) == (1 if directory == 'a' else 0), 'app relation changed during normalization')
        contexts[directory] = {'address': address, 'staticEvidenceIds': sorted({v for e in static for v in e['evidenceIds']}),
                               'appCallEdges': len(app_calls)}
    record(29, {'scriptResourceId': shared, 'contexts': contexts})

    ev_by_id = {e['id']: e for e in run['evidence']}
    twice = {ep['id'] for ep in run['endpoints'] if ep['requestUrl'] == origin+'/a/twice.json'}
    local_evidence = {key for row in run['edges'] if row['toId'] in twice and row['type']=='references_endpoint'
                      for key in row['evidenceIds'] if ev_by_id[key]['kind']=='syntax'}
    offsets = {ev_by_id[key]['locator']['offset'] for key in local_evidence}
    require(len(offsets) >= 2, 'multiple syntax occurrences of the same URL were lost')
    merged_refs = set().union(*(refs(e['evidenceRefs']) for e in joined_analysis['graph']['edges'] if not e['derived']))
    expected_refs = {(source_run, key) for source_run in (rid, peer_id) for key in local_evidence}
    require(expected_refs <= merged_refs and joined_metrics['storedEvidence'] == 2 * len(run['evidence']),
            'same local evidence IDs across different runs lose provenance')
    proofs = run['coverage']['counts']
    app_attempts = sum(e['kind'] == 'runtime' and e['actor'] == 'application' and e.get('phase') == 'attempt' for e in run['evidence'])
    collector_attempts = sum(e['kind'] == 'collector' and e['actor'] == 'collector' and e.get('phase') == 'attempt' for e in run['evidence'])
    require(proofs['evidenceDropped'] == 0 and app_attempts == proofs['applicationAttempts'] and
            collector_attempts == proofs['collectorRequests'], 'fixture request-attempt counts differ from their evidence')
    record(30, {'actualStoredEvidence': len(run['evidence']), 'actualApplicationAttempts': proofs['applicationAttempts'],
                'actualCollectorRequests': proofs['collectorRequests'], 'syntaxOffsetsForOneUrl': sorted(offsets),
                'qualifiedEvidenceRefsAcrossTwoRuns': sorted([list(ref) for ref in expected_refs]),
                'mergedEvidence': joined_metrics['storedEvidence'], 'singleRunEvidenceAfterDuplicate': len(dup['runs'][0]['evidence'])})


def write_log(data):
    LOG.parent.mkdir(exist_ok=True)
    handle = tempfile.NamedTemporaryFile(dir=LOG.parent, prefix='.python-verify-', delete=False, mode='w', encoding='utf-8')
    temp = Path(handle.name)
    try:
        with handle:
            json.dump(data, handle, ensure_ascii=False, indent=2, allow_nan=False)
            handle.write('\n')
        os.replace(temp, LOG)
    finally:
        temp.unlink(missing_ok=True)


def main():
    tests = {n: {'number': n, 'title': title, 'observations': {}} for n, title in TITLES.items()}
    report = {'suite': 'WEM local Python acceptance', 'startedAt': utc(), 'python': sys.version,
              'criteria': list(tests.values()), 'commands': {}, 'errors': {},
              'commandPaths': {'$ROOT': 'project root', '$WORK': 'disposable verification directory'}}
    protected = [SCAN, ANALYSIS, HTML, PYZ, VIEWER]
    try:
        before = {str(p.relative_to(ROOT)): file_sha(p) for p in protected}
        report['filesBefore'] = before
        source_files = sorted(p for p in (ROOT/'python/wem').rglob('*')
                              if p.is_file() and (p.suffix == '.py' or p.parent.name == 'templates'))
        report['sourcePackageSha256'] = digest({str(p.relative_to(ROOT/'python')): file_sha(p) for p in source_files})
        scan, reference = load(SCAN), load(ANALYSIS)
        run, = scan['runs']
        require(run['provenance']['kind'] == 'browser', 'expected a real browser capture')
        require(reference['source'] == scan and EmbeddedJSON.read(HTML) == reference, 'published sample chain differs')
        capture_record = ROOT/'test-results/collector.json'
        if not capture_record.is_file():
            capture_record = ROOT/'docs/verification/collector.json'
        collector = load(capture_record)
        require(collector['status'] == 'passed' and collector['example']['sha256'] == file_sha(SCAN),
                'example does not match the verified browser export')
        report['chromiumEvidence'] = {'version': collector['chromium'], 'runId': run['id'],
                                      'downloadSha256': collector['example']['sha256']}
        with tempfile.TemporaryDirectory(prefix='wem-python-verify-') as temp:
            folder = Path(temp)
            inputs = fixture_inputs(folder, scan)
            report['derivedInputs'] = {name: file_sha(path) for name, path in inputs.items()}
            report['companion'] = 'Synthetic copy of the real capture with reused local IDs and one additional origin.'
            for mode in ('source', 'zipapp'):
                work = folder/mode
                work.mkdir()
                report['commands'][mode] = []
                try:
                    cli = CLI(mode, work, folder, report['commands'][mode])
                    exercise(cli, tests, scan, reference, inputs)
                except (OSError, ValueError, KeyError, StopIteration, TypeError, TimeoutError, subprocess.SubprocessError) as error:
                    report['errors'][mode] = f'{type(error).__name__}: {error}'
            require(report['derivedInputs'] == {k: file_sha(v) for k, v in inputs.items()}, 'derived input fixtures changed')
        report['filesAfter'] = {str(p.relative_to(ROOT)): file_sha(p) for p in protected}
        require(before == report['filesAfter'], 'a published example or distribution file changed')
        # Both entry points must agree on observations. Their launch locations and package-resource paths differ.
        for n, test in tests.items():
            observations = test['observations']
            if set(observations) == {'source', 'zipapp'}:
                if n != 20:
                    require(observations['source'] == observations['zipapp'], f'entry-point mismatch on criterion {n}')
                test['status'] = 'passed'
    except (OSError, ValueError, KeyError, StopIteration, TypeError, subprocess.SubprocessError) as error:
        report['errors']['suite'] = f'{type(error).__name__}: {error}'
    for test in tests.values():
        test.setdefault('status', 'incomplete')
    report['passed'] = sum(t['status'] == 'passed' for t in tests.values())
    report['status'] = 'passed' if report['passed'] == len(tests) and not report['errors'] else 'failed'
    report['endedAt'] = utc()
    write_log(report)
    print(f"Python acceptance {report['passed']}/{len(tests)} ({report['status']}), {LOG.relative_to(ROOT)}")
    for mode, message in report['errors'].items():
        print(f'{mode}: {message}', file=sys.stderr)
    return 0 if report['status'] == 'passed' else 1


if __name__ == '__main__':
    sys.exit(main())
