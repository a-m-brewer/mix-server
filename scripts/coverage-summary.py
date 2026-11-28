#!/usr/bin/env python3
"""Prints line coverage from the reports make coverage writes.

Backend: merges every cobertura file in the given directory (one per test
project; a line counts as covered when any test project hits it). Client:
reads the Vitest lcov file. Report only: always exits 0 when the reports
exist, there are no thresholds.

Usage: coverage-summary.py [--backend DIR] [--client LCOV] [--markdown]
"""

import argparse
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path


def backend(directory):
    # (assembly, file) -> line -> covered
    lines = defaultdict(dict)
    reports = sorted(Path(directory).glob("*.cobertura.xml"))
    if not reports:
        sys.exit(f"coverage-summary: no *.cobertura.xml in {directory}")
    for report in reports:
        for package in ET.parse(report).getroot().iter("package"):
            for cls in package.iter("class"):
                file_lines = lines[(package.get("name"), cls.get("filename"))]
                for line in cls.findall("./lines/line"):
                    number = int(line.get("number"))
                    hit = int(line.get("hits")) > 0
                    file_lines[number] = file_lines.get(number, False) or hit
    return {key: (sum(v.values()), len(v)) for key, v in lines.items()}


def client(lcov):
    files, current = {}, None
    for raw in Path(lcov).read_text().splitlines():
        if raw.startswith("SF:"):
            current = raw[3:]
        elif raw.startswith("DA:"):
            hits = int(raw[3:].split(",")[1])
            covered, total = files.get(current, (0, 0))
            files[current] = (covered + (hits > 0), total + 1)
    return {("client", name): value for name, value in files.items()}


def pct(covered, total):
    return 100.0 * covered / total if total else 0.0


def totals(files, group):
    result = defaultdict(lambda: [0, 0])
    for key, (covered, total) in files.items():
        result[group(key)][0] += covered
        result[group(key)][1] += total
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--backend", help="directory with the backend *.cobertura.xml files")
    parser.add_argument("--client", help="client lcov.info")
    parser.add_argument("--markdown", action="store_true", help="GitHub job summary table")
    args = parser.parse_args()
    if not args.backend and not args.client:
        parser.error("pass --backend and/or --client")

    rows = []
    if args.backend:
        be = backend(args.backend)
        rows.append(("backend (all assemblies)", *totals(be, lambda k: "all")["all"]))
        rows += [(f"  {name}", c, t) for name, (c, t) in sorted(totals(be, lambda k: k[0]).items())]
    if args.client:
        rows.append(("client", *totals(client(args.client), lambda k: "all")["all"]))

    if args.markdown:
        print("### Line coverage (report only, not a gate)\n")
        print("| Project | Line % | Lines covered |")
        print("| --- | ---: | ---: |")
        for name, c, t in rows:
            print(f"| {name.strip()} | {pct(c, t):.1f}% | {c} / {t} |")
    else:
        for name, c, t in rows:
            print(f"{name:<34} {pct(c, t):5.1f}% lines ({c}/{t})")


if __name__ == "__main__":
    main()
