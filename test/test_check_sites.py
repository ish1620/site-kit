"""Tests for scripts/check_sites.py, run by `npm test`. Every build and site is made up; each test
has its own temporary folder, which is also the script's TMPDIR, so no two share a "before" copy."""
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'check_sites.py'
PAGE = ('<!doctype html><html lang="en"><head><link rel="stylesheet" href="/_astro/Base.CIX-Jlc-.css">'
        '<script type="module" src="/_astro/nav.sfTAO5_a.js"></script></head>'
        '<body><header><a href="/">Home</a></header><main><h1>Home</h1><p>© 2026</p></main></body></html>')
BUILD = {'index.html': PAGE, '_astro/Base.CIX-Jlc-.css': 'a{color:red}b{color:blue}',
         '_astro/nav.sfTAO5_a.js': 'import"./x.Ab12Cd34.js";go()', '_astro/x.Ab12Cd34.js': 'x()'}
TAG, LINK = 'github:someone/site-kit#v1.0.0', 'file:../kit'
COPIES = '''node -e "require('fs').cpSync('out','dist',{recursive:true})"'''
NOTHING, FAILS = 'node -e ""', 'node -e "process.exit(3)"'
PASSES = '''node -e "require('fs').writeFileSync('dist/extra.txt','')"'''  # as a test that builds again may
FAILING = '''node -e "console.log('HEAD-'+'MARKER'+'x'.repeat(4000));console.log('FAIL-'+'MARKER');process.exitCode=1"'''


def write(root: Path, files: dict):
    for name, content in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_bytes(content if isinstance(content, bytes) else content.encode())


class Case(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.tmp)
        (self.tmp / 'tmp').mkdir()

    def run_script(self, script, *args, timeout=None):
        run = subprocess.run([sys.executable, '-I', '-B', str(script), *map(str, args)], capture_output=True,
                             text=True, env={**os.environ, 'TMPDIR': str(self.tmp / 'tmp')}, timeout=timeout)
        return run.returncode, run.stdout + run.stderr

    def assertLine(self, out, *fragments):
        """One line of the output holds every fragment."""
        if not any(all(str(f) in line for f in fragments) for line in out.splitlines()):
            self.fail(f'no line with {fragments} in:\n{out}')


class Compare(Case):
    def compare(self, before: dict, after: dict, status: int, timeout=None):
        write(self.tmp / 'before', before)
        write(self.tmp / 'after', after)
        got, out = self.run_script(SCRIPT, 'compare', self.tmp / 'before', self.tmp / 'after', timeout=timeout)
        self.assertEqual(got, status, out)
        return out

    def test_identical_builds_pass(self):
        self.assertLine(self.compare(BUILD, BUILD, 0), 'identical')

    def test_hashes_that_moved_with_the_same_content_pass(self):
        moved = {k.replace('sfTAO5_a', 'Zz9Yy8Xx').replace('Ab12Cd34', 'Qq1Ww2Ee'): v.replace('Ab12Cd34', 'Qq1Ww2Ee')
                 for k, v in BUILD.items()}
        moved['index.html'] = PAGE.replace('sfTAO5_a', 'Zz9Yy8Xx')
        self.compare(BUILD, moved, 0)

    def test_a_change_on_every_page_is_one_entry_and_another_stands_apart(self):
        pages = {f'{n}/index.html': PAGE for n in 'abc'}
        after = {f'{n}/index.html': PAGE.replace('© 2026', '© 2027') for n in 'abc'}
        after['b/index.html'] = after['b/index.html'].replace('<a href="/">', '<a href="/" rel="home">')
        out = self.compare({**BUILD, **pages}, {**BUILD, **after}, 1)
        self.assertLine(out, '3 files, 3 times, first a/index.html')
        self.assertLine(out, '- © 2026')
        self.assertLine(out, '+ © 2027')
        self.assertLine(out, '1 file, 1 time, first b/index.html')
        self.assertLine(out, '+  rel="home"')

    def test_a_block_that_repeats_shows_whole_when_one_copy_goes(self):
        twice = PAGE.replace('<p>© 2026</p>', '<p>© 2026</p><p>© 2026</p>')
        self.assertLine(self.compare({**BUILD, 'index.html': twice}, BUILD, 1), '- <p>© 2026</p>')

    def test_a_changed_asset_deep_in_the_chain_shows_its_change(self):
        out = self.compare(BUILD, {**BUILD, '_astro/x.Ab12Cd34.js': 'y()'}, 1)
        self.assertLine(out, 'first _astro/x.js')
        self.assertLine(out, '+ y()')

    def test_a_changed_rule_shows_with_its_selector(self):
        out = self.compare(BUILD, {**BUILD, '_astro/Base.CIX-Jlc-.css': 'a{color:green}b{color:blue}'}, 1)
        self.assertLine(out, '… a{')
        self.assertLine(out, '- color:red}')

    def test_a_page_that_links_another_file_of_the_same_stem_differs(self):
        files = {**BUILD, '_astro/i.AAAAAAAA.js': 'a()', '_astro/i.BBBBBBBB.js': 'b()'}
        before = {**files, 'index.html': PAGE.replace('nav.sfTAO5_a', 'i.AAAAAAAA')}
        out = self.compare(before, {**files, 'index.html': PAGE.replace('nav.sfTAO5_a', 'i.BBBBBBBB')}, 1)
        self.assertLine(out, 'first index.html')

    def test_files_only_in_one_build_are_named(self):
        out = self.compare({**BUILD, 'gone.html': PAGE}, {**BUILD, 'robots.txt': ''}, 1)
        self.assertLine(out, 'only before (1): gone.html')
        self.assertLine(out, 'only after (1): robots.txt')

    def test_every_change_is_printed_in_full_however_many(self):
        before = {f'{n}/index.html': PAGE for n in range(120)}
        after = {f'{n}/index.html': PAGE.replace('<h1>Home', f'<h1>Home {n}') for n in range(120)}
        rules = ''.join(f'.r{n}{{margin:{n}px}}' for n in range(40))  # the last change, and a long one
        after['_astro/Base.CIX-Jlc-.css'] = 'a{color:red}' + rules + 'b{color:blue}'
        after.update({f'new/{n:02}.html': PAGE for n in range(25)})  # 25 new pages, then a new asset
        after['_astro/Pager.Ab12Cd34.css'] = 'p{margin:0}'
        out = self.compare({**BUILD, **before}, {**BUILD, **after}, 1)
        self.assertLine(out, '+ .r0{', '.r39{margin:39px}')
        self.assertLine(out, 'only after (26): _astro/Pager.Ab12Cd34.css, new/00.html', 'new/24.html')

    def test_a_long_file_changed_throughout_is_compared_in_seconds(self):
        def sitemap(link):
            urls = (f'<url><loc>https://example.com/p{n}/</loc>{link.format(n)}</url>' for n in range(1000))
            return {**BUILD, 'sitemap-0.xml': '<urlset>' + ''.join(urls) + '</urlset>'}
        out = self.compare(sitemap(''), sitemap('<xhtml:link hreflang="ja" href="https://example.com/ja/p{}/"/>'), 1,
                           timeout=60)
        self.assertLine(out, 'files changed: 1; distinct changes: 1000')

    def test_a_changed_binary_file_is_shown_as_binary(self):
        out = self.compare({**BUILD, 'og.png': b'\0\1'}, {**BUILD, 'og.png': b'\0\2\3'}, 1)
        self.assertLine(out, '+ binary, 3 bytes')

    def test_nothing_to_compare_is_an_error(self):
        for name, before, error in (('missing', None, 'no build folder'), ('no page', {'a.txt': ''}, 'no HTML page'),
                                    ('cycle', {**BUILD, '_astro/x.Ab12Cd34.js': 'import"./nav.sfTAO5_a.js"'}, 'cycle'),
                                    ('twice', {**BUILD, '_astro/a/x.Ab12Cd34.js': 'y()'}, 'two assets named x.Ab12Cd34.js')):
            with self.subTest(name):
                shutil.rmtree(self.tmp / 'before', ignore_errors=True)
                if before is None:
                    write(self.tmp / 'after', BUILD)
                    status, out = self.run_script(SCRIPT, 'compare', self.tmp / 'before', self.tmp / 'after')
                    self.assertEqual(status, 2, out)
                    self.assertLine(out, error)
                else:
                    self.assertLine(self.compare(before, BUILD, 2), error)

    def test_a_name_is_read_whole_and_only_a_hash_is_dropped(self):
        spec = importlib.util.spec_from_file_location('check_sites', SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.assertEqual(module.plain_of(b'Base.CIX-Jlc-.css'), b'Base.css')
        for near in (b'Base.css', b'Base.CIX-Jlc.css', b'Base.CIX-Jlc-x.css', b'Base.CIX!Jlc-.css', b'Base.CIX-Jlc-',
                     b'.CIX-Jlc-.css'):
            self.assertEqual(module.plain_of(near), near)
        self.assertEqual(module.NAME.findall(b'"/_astro/Base.CIX-Jlc-.css.map"'), [b'_astro', b'Base.CIX-Jlc-.css.map'])


class Sites(Case):
    """`before` and `after` on a made-up layout: a copy of the script in kit/, sites beside it."""

    def setUp(self):
        super().setUp()
        self.kit = self.tmp / 'sites' / 'kit'
        write(self.kit, {'package.json': '{"name": "site-kit"}', 'scripts/check_sites.py': SCRIPT.read_bytes()})

    def site(self, name='site-a', *, spec=TAG, module='copy', build=COPIES, page=PAGE, test=None,
             field='dependencies'):
        """Write a site: its package.json (the kit in `field`), the page its build copies, its installed kit
        ('copy', a folder to link to, or None)."""
        site = self.kit.parent / name
        scripts = {'build': build, **({'test': test} if test is not None else {})}
        write(site, {'package.json': json.dumps({'scripts': scripts, field: {'site-kit': spec}}),
                     'out/index.html': page})
        installed = site / 'node_modules' / 'site-kit'
        if installed.is_symlink() or installed.is_file():
            installed.unlink()
        shutil.rmtree(installed, ignore_errors=True)
        if module == 'copy':
            write(installed, {'package.json': '{"name": "site-kit"}'})
        elif module:
            installed.parent.mkdir(exist_ok=True)
            installed.symlink_to(module, target_is_directory=True)
        return site

    def check(self, *args, status=None):
        got, out = self.run_script(self.kit / 'scripts' / 'check_sites.py', *args)
        if status is not None:
            self.assertEqual(got, status, out)
        return out

    def before(self, name='site-a', **site):
        self.check('before', self.site(name, **site), status=0)
        return self.kit.parent / name

    def link(self, name='site-a', **site):
        return self.site(name, spec=LINK, module=self.kit, **site)

    def test_before_then_after_compares_the_two_builds(self):
        site = self.before()
        self.link()
        self.assertLine(self.check('after', site, status=0), 'identical')
        self.link(page=PAGE.replace('<h1>Home', '<h1>Away'))
        self.assertLine(self.check('after', site, status=1), '+ Away')
        self.check('after', '--release', self.before(), status=0)

    def test_the_sites_are_found_beside_the_kit(self):
        self.before('site-a')
        self.before('site-b', field='devDependencies')
        write(self.kit.parent / 'other', {'package.json': '{}'})
        out = self.check('after', '--release', status=0)
        self.assertLine(out, 'site-b: site-kit', TAG)
        self.assertNotIn('other', out)

    def test_the_wrong_kit_stops_every_build(self):
        other = self.tmp / 'other-kit'
        write(other, {'package.json': '{}'})
        for args, site in ((['before'], {'module': self.kit}), (['before'], {'spec': LINK}),
                           (['before'], {'module': None}), (['after'], {'spec': LINK}),
                           (['after'], {'spec': LINK, 'module': other}), (['after', '--release'], {'module': self.kit})):
            with self.subTest(args=args, site=site):
                for name in ('site-a', 'site-z'):  # both ready, site-z right: only site-a's kit can stop the run
                    self.before(name)
                if args == ['after']:
                    self.link('site-z')
                shutil.rmtree(self.kit.parent / 'site-z' / 'dist')
                out = self.check(*args, self.site(**site), self.kit.parent / 'site-z', status=2)
                self.assertLine(out, 'nothing was built')
                self.assertNotIn('  site-z:', out)
                self.assertFalse((self.kit.parent / 'site-z' / 'dist').exists())

    def test_a_build_that_fails_or_writes_no_page_is_an_error(self):
        for build, error in ((FAILS, 'build failed'), (NOTHING, 'left no HTML page')):
            with self.subTest(error):
                site = self.site(build=COPIES)
                self.check('before', site, status=0)
                self.site(build=build)  # dist/ from the last build is still there: it must not pass
                self.assertLine(self.check('before', site, status=2), error, site)
                self.link(build=build)
                self.assertLine(self.check('after', site, status=2), error)

    def test_no_site_a_broken_package_json_or_a_folder_without_the_kit_is_an_error(self):
        self.assertLine(self.check('before', status=2), 'no site found')
        write(self.kit.parent / 'other', {'package.json': '{}'})
        self.assertLine(self.check('before', self.kit.parent / 'other', status=2), "doesn't list site-kit")
        write(self.kit.parent / 'broken', {'package.json': '{'})
        self.assertLine(self.check('before', status=2), "can't read", 'broken')

    def test_after_needs_a_before_copy(self):
        self.assertLine(self.check('after', self.link(), status=2), 'run "before" first')

    def test_each_site_s_tests_run_after_its_comparison(self):
        self.before('site-a')
        self.before('site-b')
        self.before('site-c')
        self.link('site-a', test=FAILING)
        self.link('site-b', test=PASSES)
        self.link('site-c', test=' ')
        out = self.check('after', status=1)
        self.assertLine(out, 'FAIL-MARKER')
        self.assertNotIn('HEAD-MARKER', out)  # a failed suite's output is cut to its end
        self.assertNotIn('extra.txt', out)  # site-b's test wrote it after the comparison
        self.assertLine(out, 'tests failed: site-a')
        self.assertLine(out, 'site-b: tests passed')
        self.assertLine(out, 'site-c: no test script')
        self.assertNotIn('FAIL-MARKER', self.check('before', self.site('site-a', test=FAILING), status=0))
        self.link('site-a', build=FAILS, test=FAILING)
        self.assertNotIn('FAIL-MARKER', self.check('after', self.kit.parent / 'site-a', status=2))

    def test_an_option_it_does_not_know_is_a_usage_error(self):
        for args in (['after', '--without', 'footer'], ['compare', 'a'], ['before', '--release'], ['check']):
            with self.subTest(args):
                self.assertLine(self.check(*args, status=2), 'python3 -I scripts/check_sites.py before')


if __name__ == '__main__':
    unittest.main()
