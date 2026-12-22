"""Check what a change to site-kit does to the sites' built pages.

  python3 -I scripts/check_sites.py before [<site folder>...]
  python3 -I scripts/check_sites.py after [--release] [<site folder>...]
  python3 -I scripts/check_sites.py compare <build A> <build B>

"before" builds each site on the released kit and keeps a copy. "after" builds it again on this kit,
linked into the site (with --release, on the released kit), compares the build with the copy, then
runs the site's `npm test`. "compare" compares any two build folders. With no folders named, the
sites are the folders beside the kit whose package.json lists site-kit. A build runs with the old
dist/ moved aside, so a build that writes nothing can't pass the old one.

The comparison is exact, except that a hashed name in _astro/ is read as the name without its hash
and a digest of the file's content, the names it holds read the same way: a hash that moved with no
change in content counts as the same, a changed file it reaches doesn't. Every file only one build
has is named, the assets first, and so is a changed asset whose name without its hash another asset
shares. Each distinct change in the rest is printed once and in full, with how many files share it
and the first of them: a change made the same way on every page is one entry, one whose text differs
from page to page (each page's own address, say) an entry per page. Read every entry.

Exit status: 0 when nothing differs and no site's tests fail (a site with no test script is named);
1 when something differs or a suite fails; 2 when the check stopped short: a usage error, no site,
the wrong kit installed, a failed build (the sites after it go unchecked), a build folder missing or
without a page, or assets that share a name or refer to each other in a cycle.
"""
import difflib
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

KIT = Path(__file__).resolve().parents[1]
SNAPSHOTS = Path(tempfile.gettempdir()) / 'site-kit-check'
# A whole file name as it stands in a page, a stylesheet or a script, so that
# "Base.Ab12Cd34.css.map" is not a mention of "Base.Ab12Cd34.css".
NAME = re.compile(rb'[\w.-]+')
# An asset's name: its stem, the 8-character hash (letters, digits, "-" and "_"), its extension.
HASHED = re.compile(rb'(.+)\.[A-Za-z0-9_-]{8}(\.[A-Za-z0-9]+)')
# The pieces a change is made of: in markup, a tag's name, each attribute, the tag's end, a text;
# anywhere else, the text up to and with each ; { } , or line end.
MARKUP = re.compile(rb'<[^>]*>?|[^<]+')
TAG_PART = re.compile(rb'<[^\s>]*|\s+[^\s=>]+(?:\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>]*))?|\s*/?>')
PLAIN = re.compile(rb'[^;{},\n]*[;{},\n]|[^;{},\n]+')


class CheckError(Exception):
    """The check stopped short: main() prints the reason and returns 2."""


def plain_of(name: bytes) -> bytes:
    """An asset's name without its hash."""
    hashed = HASHED.fullmatch(name)
    return hashed.group(1) + hashed.group(2) if hashed else name


class Build:
    """A build folder: its files outside _astro/, and each asset's key (plain name#digest)."""

    def __init__(self, root: Path):
        if not root.is_dir():
            raise CheckError(f'no build folder: {root}')
        self.root = root
        self.files = {p.relative_to(root) for p in root.rglob('*') if p.is_file() and p.relative_to(root).parts[0] != '_astro'}
        if not any(f.suffix == '.html' for f in self.files):
            raise CheckError(f'no HTML page in {root}')
        assets = [p for p in sorted((root / '_astro').rglob('*')) if p.is_file()]
        self.paths = {p.name.encode(): p for p in assets}
        if len(self.paths) < len(assets):
            twice = next(name for name, count in Counter(p.name for p in assets).items() if count > 1)
            raise CheckError(f'two assets named {twice} in {root}')
        self.keys, chain = {}, []

        def key(name):  # from the leaves up: a file's key holds the keys of the names it holds
            if name in chain:
                cycle = ' → '.join(n.decode() for n in chain[chain.index(name):] + [name])
                raise CheckError(f'assets refer to each other in a cycle in {root}: {cycle}')
            if name not in self.keys:
                chain.append(name)
                data = self.paths[name].read_bytes()
                for other in sorted(set(NAME.findall(data)) & self.paths.keys()):
                    key(other)
                chain.pop()
                self.keys[name] = plain_of(name) + b'#' + hashlib.sha256(self.keyed(data)).hexdigest()[:16].encode()

        for name in self.paths:
            key(name)

    def keyed(self, data: bytes) -> bytes:
        return NAME.sub(lambda m: self.keys.get(m.group(), m.group()), data)

    def unmatched(self, other: 'Build') -> list:
        """The assets whose keys the other build lacks."""
        left, names = Counter(self.keys.values()) - Counter(other.keys.values()), []
        for name, key in sorted(self.keys.items()):
            if left[key]:
                left[key] -= 1
                names.append(name)
        return names


def pieces(data: bytes, markup: bool) -> list:
    if not markup:
        return PLAIN.findall(data)
    out = []
    for part in MARKUP.findall(data):
        inner = TAG_PART.findall(part) if part.startswith(b'<') else []
        out += inner if b''.join(inner) == part else [part]
    return out


def edits(old: list, cur: list) -> list:
    """Each change as (removed, added, the 3 pieces before it). The equal ends are set aside first, and
    a piece found all through a long file starts no match (difflib's autojunk): without both, a file
    changed throughout takes minutes. Neither can make two different pieces read as equal."""
    head, both = 0, min(len(old), len(cur))
    while head < both and old[head] == cur[head]:
        head += 1
    tail = 0
    while tail < both - head and old[-1 - tail] == cur[-1 - tail]:
        tail += 1
    ops = difflib.SequenceMatcher(None, old[head:len(old) - tail], cur[head:len(cur) - tail]).get_opcodes()
    return [(tuple(old[head + i1:head + i2]), tuple(cur[head + j1:head + j2]), old[max(0, head + i1 - 3):head + i1])
            for op, i1, i2, j1, j2 in ops if op != 'equal']


def shown(data: bytes) -> str:
    return data.decode('utf-8', 'replace').replace('\r', '\\r').replace('\n', '\\n').replace('\t', '\\t')


def compare(before: Path, after: Path) -> bool:
    """Print what differs between two build folders; return True if nothing does."""
    b, a = Build(before), Build(after)
    pairs = [(f, b.root / f, a.root / f) for f in sorted(b.files & a.files)]
    lost, added = b.unmatched(a), a.unmatched(b)
    gone, new = [], []  # the files only one build has, the assets first: fewer, and easy to miss
    for plain in sorted({plain_of(n) for n in lost + added}):
        olds, news = [n for n in lost if plain_of(n) == plain], [n for n in added if plain_of(n) == plain]
        if len(olds) == len(news) == 1:  # one file of that name changed: show how
            pairs.append((Path('_astro', plain.decode()), b.paths[olds[0]], a.paths[news[0]]))
        else:
            gone += [f'_astro/{n.decode()}' for n in olds]
            new += [f'_astro/{n.decode()}' for n in news]
    gone += sorted(map(str, b.files - a.files))
    new += sorted(map(str, a.files - b.files))
    changes, changed = {}, 0
    for f, path_b, path_a in pairs:
        raw_b, raw_a = path_b.read_bytes(), path_a.read_bytes()
        if raw_b == raw_a and f.parts[0] != '_astro':
            continue  # equal bytes can only differ through an asset, which is compared itself
        data_b, data_a = b.keyed(raw_b), a.keyed(raw_a)
        if data_b == data_a:
            continue
        changed += 1
        markup = f.suffix in ('.html', '.xml', '.svg')
        if b'\0' in data_b + data_a:
            found = [((f'binary, {len(raw_b)} bytes'.encode(),), (f'binary, {len(raw_a)} bytes'.encode(),), ())]
        else:
            found = edits(pieces(data_b, markup), pieces(data_a, markup))
        for removed, put, context in found:
            entry = changes.setdefault((removed, put), [0, set(), f, context])
            entry[0] += 1
            entry[1].add(f)
    print(f'  pages compared: {sum(f.suffix == ".html" for f, _, _ in pairs)}')
    for label, names in (('only before', gone), ('only after', new)):
        if names:
            print(f'  {label} ({len(names)}): ' + ', '.join(names))
    if changed:
        print(f'  files changed: {changed}; distinct changes: {len(changes)}')
    for (removed, put), (times, files, first, context) in changes.items():
        print(f'  {len(files)} file{"s" * (len(files) != 1)}, {times} time{"s" * (times != 1)}, first {first}:')
        if context:
            print(f'    … {shown(b"".join(context))[-200:]}')
        for sign, part in (('-', removed), ('+', put)):
            if part:
                print(f'    {sign} {shown(b"".join(part))}')
    same = not (gone or new or changed)
    print('  identical' if same else '  DIFFERENT')
    return same


def package(site: Path) -> dict:
    try:
        data = json.loads((site / 'package.json').read_text(encoding='utf-8'))
    except (OSError, ValueError) as e:
        raise CheckError(f"can't read {site / 'package.json'}: {e}")
    return data if isinstance(data, dict) else {}


def kit_spec(site: Path):
    """The site-kit spec in the site's package.json, or None when it doesn't list the kit."""
    for field in ('dependencies', 'devDependencies'):
        deps = package(site).get(field)
        if isinstance(deps, dict) and 'site-kit' in deps:
            return str(deps['site-kit'])
    return None


def find_sites(folders) -> list:
    """Each site folder with its kit spec: the folders given, or every site beside the kit."""
    if not folders:
        sites = [(p, kit_spec(p)) for p in sorted(KIT.parent.iterdir()) if (p / 'package.json').is_file()]
        sites = [(p, spec) for p, spec in sites if spec is not None]
        if not sites:
            raise CheckError(f'no site found: no package.json in a folder of {KIT.parent} lists site-kit')
        return sites
    sites = []
    for site in (Path(f).resolve() for f in folders):
        if not (site / 'package.json').is_file():
            raise CheckError(f'not a site folder: {site}')
        if kit_spec(site) is None:
            raise CheckError(f"{site / 'package.json'} doesn't list site-kit")
        sites.append((site, kit_spec(site)))
    return sites


def kit_problem(site: Path, spec: str, released: bool):
    """Why this site's build wouldn't use the kit this step is about, with the fix; None if it would."""
    installed = site / 'node_modules' / 'site-kit'
    link = f'in {site.name}, run: npm install {os.path.relpath(KIT, site)}'
    by_tag = f'in {site.name}, install the released kit by its tag (npm install <the tag spec>)'
    if released and spec.startswith('file:'):
        return f'{site.name}: package.json links the kit ({spec}), but this step checks the released one; {by_tag}'
    if not installed.exists():
        return f'{site.name}: no kit in node_modules/site-kit; {by_tag if released else link}'
    if released and site / 'node_modules' not in installed.resolve().parents:
        return f'{site.name}: node_modules/site-kit is a link to {installed.resolve()}, not an installed copy; {by_tag}'
    if not released and installed.resolve() != KIT:
        return f'{site.name}: node_modules/site-kit is not a link to this kit ({KIT}); {link}'
    return None


def build(site: Path) -> Path:
    """Run the site's build with its old dist/ moved aside; return the new dist/."""
    dist, previous = site / 'dist', SNAPSHOTS / f'{site.name}-previous-dist'
    where = ''
    if dist.exists():
        shutil.rmtree(previous, ignore_errors=True)
        previous.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(dist, previous)
        where = f' (the dist/ from before this run is in {previous})'
    print(f'building {site.name} …')
    run = subprocess.run(['npm', 'run', 'build'], cwd=site, capture_output=True, text=True)
    if run.returncode != 0:
        print(run.stdout[-3000:], run.stderr[-3000:], sep='\n')
        raise CheckError(f'build failed in {site}{where}')
    if not any(dist.rglob('*.html')):
        raise CheckError(f'the build left no HTML page in {dist}{where}')
    return dist


def tests_pass(site: Path) -> bool:
    """Run the site's `npm test`; a site with no test script (or a blank one) is said to have none."""
    script = package(site).get('scripts', {}).get('test')
    if not isinstance(script, str) or not script.strip():
        print(f'{site.name}: no test script')
        return True
    run = subprocess.run(['npm', 'test'], cwd=site, capture_output=True, text=True)
    if run.returncode != 0:
        print(run.stdout[-3000:], run.stderr[-3000:], sep='\n')
        return False
    print(f'{site.name}: tests passed')
    return True


def run(argv) -> int:
    command, args = (argv[0], argv[1:]) if argv else (None, [])
    release = command == 'after' and '--release' in args
    folders = [arg for arg in args if not (release and arg == '--release')]
    if command not in ('before', 'after', 'compare') or any(f.startswith('-') for f in folders) \
            or (command == 'compare' and len(folders) != 2):
        print(__doc__)
        return 2
    if command == 'compare':
        return 0 if compare(Path(folders[0]), Path(folders[1])) else 1
    sites = find_sites(folders)
    problems = []
    for site, spec in sites:
        print(f'{site.name}: site-kit {spec}')
        problems.append(kit_problem(site, spec, released=command == 'before' or release))
        if command == 'after' and not (SNAPSHOTS / site.name).is_dir():
            problems.append(f'{site.name}: no "before" copy in {SNAPSHOTS / site.name}; run "before" first')
    if any(problems):
        raise CheckError('nothing was built.\n  ' + '\n  '.join(p for p in problems if p))
    failed = []
    for site, _ in sites:
        dist, snapshot = build(site), SNAPSHOTS / site.name
        if command == 'before':
            shutil.rmtree(snapshot, ignore_errors=True)
            shutil.copytree(dist, snapshot)
            print(f'  kept a copy in {snapshot}')
            continue
        print(f'{site.name}: before → after')
        if not compare(snapshot, dist):  # before the tests, which may rebuild dist/
            failed.append(f'differs: {site.name}')
        if not tests_pass(site):
            failed.append(f'tests failed: {site.name}')
    print(*failed, sep='\n')
    return 1 if failed else 0


def main(argv) -> int:
    try:
        return run(argv)
    except (CheckError, OSError) as e:
        print(f'error: {e}', file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
