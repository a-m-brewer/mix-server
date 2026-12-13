#!/usr/bin/env python3
"""guard: no test may be skipped, or failure accepted, without an issue and an expiry.

A CI step for any repo (Forgejo or GitHub Actions), standard library only. It finds:

- skip markers in test code (pytest skip/xfail, unittest skip, xunit Skip=, [Ignore],
  jest/vitest .skip, xit, Maestro excludeTags, JUnit @Disabled, Go t.Skip, Rust #[ignore]);
- every entry of a known-failures / accepted / baseline-exceptions / quarantine file;
- "accepted failure", "known failing", "baseline exception" lines in docs and config;

and each must carry issue=<n> (or an issue URL) and expires=<YYYY-MM-DD>, on its own
line, up to 3 lines above or 2 below (a comment, or the skip's reason). A missing or
bad marker, or a date before today, fails with file:line. In the workflow files it
also fails on continue-on-error (anything but false) and on `|| true`, `|| :` or
`|| exit 0` in a test step (one whose text names tests, pytest, jest, eval, ...).

  guard.py [--root DIR] [--today YYYY-MM-DD] [--list]

--list prints the whole inventory as JSON (problem null when fine) and exits 0.
Otherwise: exit 0 clean (silent), 1 findings (file:line lines on stderr), 2 bad config.

Config (optional): <root>/.ci-guard.json, every key optional, all added to the defaults:
  {"exclude": [glob], "known_failure_files": [glob], "patterns": [{"kind", "files": [glob], "regex"}],
   "allow": [{"file": glob, "regex", "why"}]}
Globs match the path relative to the root (fnmatch: * also matches /). "allow" is for a
skip that isn't a failure (an opt-in live test, a missing tool): a marker whose file and
line match passes, with its "why" in the inventory. Keep it short; reviewers read it.
"""
import argparse
import datetime
import fnmatch
import json
import os
import re
import sys
from pathlib import Path

CONFIG = ".ci-guard.json"
SKIP_DIRS = {".git", "node_modules", "vendor", ".venv", "venv", "__pycache__", "dist", "build",
             "bin", "obj", "target", ".tox", ".mypy_cache", ".pytest_cache", "Pods", "DerivedData"}
JS = ["*.js", "*.jsx", "*.ts", "*.tsx", "*.mjs", "*.cjs"]
PATTERNS = [
    ("pytest", ["*.py"], r"@pytest\.mark\.(skip|skipif|xfail)\b|\bpytest\.(skip|xfail)\("),
    ("unittest", ["*.py"], r"@unittest\.(skip|skipIf|skipUnless|expectedFailure)\b|\.skipTest\(|\bSkipTest\("),
    ("xunit", ["*.cs", "*.fs", "*.vb"], r"\[\s*(Fact|Theory)\b[^\]]*\bSkip\s*="),
    ("ignore", ["*.cs", "*.fs", "*.vb"], r"\[\s*Ignore\b|\bAssert\.Ignore\("),
    ("jest", JS, r"\b(it|test|describe|context|suite)\.(skip|todo|failing)\b|\bx(it|test|describe)\s*\("),
    ("maestro", ["*maestro*.yaml", "*maestro*.yml"], r"^\s*excludeTags\s*:"),
    ("junit", ["*.java", "*.kt"], r"@(Disabled|Ignore)\b"),
    ("go", ["*_test.go"], r"\bt\.Skip(f|Now)?\("),
    ("rust", ["*.rs"], r"#\[ignore\b"),
    ("accepted", ["*.md", "*.txt", "*.rst", "*.yml", "*.yaml", "*.json", "*.toml", "*.ini", "*.cfg"],
     r"(?i)\b(known|accepted|expected)[- _](test[- _])?fail(ures?|ing|s)?\b|\bbaseline[- _]exceptions?\b"),
]
KNOWN_FILES = ["*known[-_]fail*", "*accepted[-_]fail*", "*expected[-_]fail*", "*baseline[-_]exception*",
               "*quarantine*", "*.xfail"]
WORKFLOWS = [".forgejo/workflows/*", ".github/workflows/*", ".gitea/workflows/*"]
ISSUE = re.compile(r"""\bissue["']?\s*[=:]\s*["']?#?(\d+)|(https?://\S+?/issues/\d+)""", re.I)
EXPIRES = re.compile(r"""\bexpires["']?\s*[=:]\s*["']?(\d[\d-]*)""", re.I)
MARKER_ONLY = re.compile(r"""^\s*-?\s*["']?(issue|expires)\b""", re.I)
COMMENT = re.compile(r"^\s*(#|//|;|<!--|/\*|\*)")
STRUCTURAL = re.compile(r"^[\s\[\]{}(),]*$")
CONTINUE = re.compile(r"^\s*-?\s*continue-on-error\s*:\s*(?!false\s*(#.*)?$)\S")
OR_TRUE = re.compile(r"\|\|\s*(true|:|exit\s+0)(?![\w-])")
TEST_STEP = re.compile(r"(?i)\b(tests?|pytest|unittest|jest|vitest|mocha|maestro|evals?|spec|xunit|nunit|ctest)\b")
ABOVE, BELOW = 3, 2


class Fail(Exception):
    pass


def load_config(root):
    path = root / CONFIG
    try:
        cfg = json.loads(path.read_text()) if path.exists() else {}
        patterns = [(k, list(f), re.compile(r)) for k, f, r in PATTERNS]
        patterns += [(p.get("kind", "custom"), list(p["files"]), re.compile(p["regex"]))
                     for p in cfg.get("patterns", [])]
        allow = [(a["file"], re.compile(a["regex"]), str(a["why"])) for a in cfg.get("allow", [])]
        if any(not why.strip() for *_, why in allow):
            raise ValueError("every allow entry needs a why")
        return {"exclude": [CONFIG] + list(cfg.get("exclude", [])), "patterns": patterns, "allow": allow,
                "known": KNOWN_FILES + list(cfg.get("known_failure_files", []))}
    except (ValueError, KeyError, TypeError, AttributeError, re.error) as e:
        raise Fail(f"{path}: {e}")


def files(root, exclude):
    for d, dirs, names in os.walk(root):
        dirs[:] = sorted(x for x in dirs if x not in SKIP_DIRS)
        for n in sorted(names):
            rel = (Path(d) / n).relative_to(root).as_posix()
            if not any(fnmatch.fnmatch(rel, g) for g in exclude):
                yield rel


def matches(rel, globs):
    return any(fnmatch.fnmatch(rel, g) or fnmatch.fnmatch(rel.rsplit("/", 1)[-1].lower(), g) for g in globs)


def annotate(lines, i, items):
    """issue and expires for the item at line i: its own line first, then nearby lines that aren't items."""
    issue = expires = None
    near = [i] + [j for j in range(i - 1, i - ABOVE - 1, -1)] + list(range(i + 1, i + BELOW + 1))
    for j in near:
        if not 0 <= j < len(lines) or (j != i and j in items):
            continue
        if issue is None and (m := ISSUE.search(lines[j])):
            issue = m.group(1) or m.group(2)
        if expires is None and (m := EXPIRES.search(lines[j])):
            expires = m.group(1)
    return issue, expires


def problem(issue, expires, today):
    missing = [k for k, v in (("issue=", issue), ("expires=", expires)) if v is None]
    if missing:
        return "no " + ", no ".join(missing)
    try:
        if datetime.date.fromisoformat(expires) < today:
            return f"expired {expires} (issue {issue})"
    except ValueError:
        return f"bad expires date {expires}"
    return None


def scan_markers(rel, lines, cfg, today):
    if matches(rel, cfg["known"]):
        items = {i: "known-failures" for i, line in enumerate(lines)
                 if not (COMMENT.match(line) or STRUCTURAL.match(line) or MARKER_ONLY.match(line))}
    else:
        rules = [(k, rx) for k, globs, rx in cfg["patterns"] if matches(rel, globs)]
        items = {}
        for i, line in enumerate(lines):
            for kind, rx in rules:
                if rx.search(line):
                    items.setdefault(i, kind)
    for i, kind in items.items():
        issue, expires = annotate(lines, i, items)
        why = next((w for g, rx, w in cfg["allow"] if fnmatch.fnmatch(rel, g) and rx.search(lines[i])), None)
        item = {"file": rel, "line": i + 1, "kind": kind, "text": lines[i].strip()[:200],
                "issue": issue, "expires": expires, "problem": None if why else problem(issue, expires, today)}
        yield item | ({"allowed": why} if why else {})


def scan_workflow(rel, lines):
    step_indent, step_lines = None, []

    def close():
        if step_lines and TEST_STEP.search(" ".join(lines[j] for j in step_lines)):
            for j in step_lines:
                if OR_TRUE.search(lines[j]):
                    yield j, "or-true", "a test step must not hide its exit code"

    for i, line in enumerate(lines):
        if CONTINUE.match(line):
            yield i, "continue-on-error", "a job or step must not be allowed to fail"
        if not line.strip() or COMMENT.match(line):
            continue
        indent = len(line) - len(line.lstrip())
        if step_indent is not None and (indent < step_indent or (indent == step_indent and line.lstrip().startswith("-"))):
            yield from close()
            step_indent, step_lines = None, []
        if step_indent is None and re.match(r"^\s*-\s", line):
            step_indent = indent
        if step_indent is not None:
            step_lines.append(i)
    yield from close()


def inventory(root, today):
    cfg = load_config(root)
    out = []
    for rel in files(root, cfg["exclude"]):
        try:
            lines = (root / rel).read_text(errors="replace").splitlines()
        except OSError as e:
            raise Fail(f"{rel}: {e}")
        out += scan_markers(rel, lines, cfg, today)
        if matches(rel, WORKFLOWS) and rel.endswith((".yml", ".yaml")):
            out += [{"file": rel, "line": i + 1, "kind": k, "text": lines[i].strip()[:200],
                     "issue": None, "expires": None, "problem": p} for i, k, p in scan_workflow(rel, lines)]
    return sorted(out, key=lambda x: (x["file"], x["line"]))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--root", default=".")
    ap.add_argument("--today", help="YYYY-MM-DD (default: today, UTC)")
    ap.add_argument("--list", action="store_true", help="print the inventory as JSON and exit 0")
    a = ap.parse_args(argv)
    try:
        today = datetime.date.fromisoformat(a.today) if a.today else datetime.datetime.now(datetime.UTC).date()
        items = inventory(Path(a.root).resolve(), today)
    except (Fail, ValueError) as e:
        print(f"guard: {e}", file=sys.stderr)
        return 2
    if a.list:
        print(json.dumps(items, indent=1, ensure_ascii=False))
        return 0
    bad = [x for x in items if x["problem"]]
    for x in bad:
        print(f"{x['file']}:{x['line']}: {x['kind']}: {x['problem']}", file=sys.stderr)
    if bad:
        print(f"guard: {len(bad)} finding(s). Every skip or accepted failure needs issue=<n> and "
              "expires=<YYYY-MM-DD> beside it; workflows may not let tests fail.", file=sys.stderr)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
