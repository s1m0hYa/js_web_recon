"""Local JSON post-processing commands shared by source and zipapp entry points."""

import argparse
import json
import sys

from .io import WEMError, check_output, read_input, write_atomic, write_json
from .merge import merge
from .normalize import normalize
from .report import report
from .summary import summary
from .validation import validate


def _parser():
    parser = argparse.ArgumentParser(prog="wem", description="Offline Web Endpoint Mapper")
    commands = parser.add_subparsers(dest="command", required=True)
    descriptions = {
        "validate": "Check structure, provenance and graph references",
        "summary": "Print counts of records and issues as JSON",
        "merge": "Combine original scan files by run",
        "normalize": "Create a standalone analysis from a scan",
        "report": "Create an offline HTML report with embedded JSON",
    }
    for name, help_text in descriptions.items():
        cmd = commands.add_parser(name, help=help_text, description=help_text)
        cmd.add_argument("inputs", metavar="INPUT", nargs="+" if name == "merge" else 1)
        cmd.add_argument("--max-input-mib", type=int, default=128, metavar="MiB",
                         help="combined input JSON limit in MiB (default 128)")
        if name in ("normalize", "merge", "report"):
            cmd.add_argument("-o", "--output", required=True, metavar="OUTPUT")
        if name == "normalize":
            cmd.add_argument("--derive", action="store_true", help="add evidence-backed page/endpoint candidates")
            cmd.add_argument("--route-groups", action="store_true", help="group candidate numeric/UUID endpoint paths")
            cmd.add_argument("--mask", action="store_true", help="pseudonymize URLs and remove snippets in the output")
    return parser


def main(argv=None):
    args = _parser().parse_args(argv)
    try:
        if args.max_input_mib <= 0 or args.max_input_mib > sys.maxsize // 1048576:
            raise WEMError("--max-input-mib must be a positive, representable size")
        if getattr(args, "output", None):
            check_output(args.output, args.inputs)
        remaining = args.max_input_mib * 1048576
        items = []
        for path in args.inputs:
            item = read_input(path, remaining)
            try:
                validate(item.data)
                if args.command in ("merge", "normalize") and item.data["kind"] != "wem.scan":
                    raise WEMError(f"{args.command} requires a wem.scan input")
            except WEMError as err:
                raise WEMError(f"{path}: {err}") from err
            items.append(item)
            remaining -= item.size
        item = items[0]
        if args.command == "summary":
            print(json.dumps(summary(item.data), ensure_ascii=True, indent=2))
        elif args.command == "validate":
            print(f"OK {item.data['kind']} 1.0")
        else:
            if args.command == "report":
                html = report(item.data)
                write_atomic(args.output, lambda output: output.write(html))
            else:
                result = (merge(items) if args.command == "merge" else
                          normalize(item, args.derive, args.route_groups, args.mask))
                validate(result)
                write_json(args.output, result)
            print(args.output)
        return 0
    except (OSError, ValueError, RecursionError, OverflowError) as err:
        print(f"wem: {err}", file=sys.stderr)
        return 1
