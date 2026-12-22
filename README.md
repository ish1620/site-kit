# site-kit

Shared Astro building blocks for a few personal sites. Each block is built the same way on every
site; each site sets its look with `--kit-*` CSS variables. Made for those sites; not a
general-purpose package. What each block takes and does is in the comments of its file in
`src/`.

## Blocks

- `site-kit/i18n`: `defineLocales()`: language tags, names, addresses and the sitemap's settings.
- `site-kit/content`: helpers for content kept in one folder per language (`<lang>/<slug>.md`),
  among them `checkTranslations()`, which stops a build when a translation's front matter differs
  from the original's beyond the translated fields.
- `site-kit/publish`: `publishPost()` dates every language version of a post today and takes off
  `draft: true`, runs the site's build, checks each version's page and feed, and puts every changed
  file back when anything fails.
- `site-kit/SiteHead.astro`: the tags a page's `<head>` starts with.
- `site-kit/SkipLink.astro`: "Skip to content", shown on keyboard focus.
- `site-kit/SiteHeader.astro`: a sticky header, the site's name or logo in its slot, the language
  links on the right (`LanguageNav.astro`, a row of codes), or a drop-down a site puts in its
  `languages` slot (`LanguageMenu.astro`). Both remember the chosen language.
- `site-kit/LaneRow.astro` and `site-kit/LaneMenu.astro`: the lanes under the header, a row of
  links while it fits and a picker when it would overflow, and a menu in that row. Until its script
  measures the row, the site's CSS guesses: it shows the picker below the narrowest window its row
  fits, with `@media (width < …) { .kit-lane-row:not([data-lanes]) .kit-lanes { height: 0;
  visibility: hidden; overflow: hidden } .kit-lane-row:not([data-lanes]) .kit-lane-picker {
  display: block } }`.
- Menus: the drop-down, the lane picker and, on a page that draws either, any
  `<details data-kit-menu>` of the site's close on a press outside them, on Escape, and when a link
  in them is chosen.
- `site-kit/Pager.astro`: the page numbers under a list.
- `site-kit/RandomLink.astro` and `site-kit/RandomPage.astro`: Random, a link to a bare `/random/`
  page that jumps to one of the site's pages before anything is drawn.
- `site-kit/SiteFooter.astro`: the footer: the site's links, then "© year name".
- `site-kit/NotFound.astro`: the body of the "page not found" page, in every language the site has.
- `site-kit/routes`: `robotsTxt()` and `langRedirect()` for `/robots.txt` and `/lang-redirect.js`.
- `site-kit/feed`: `feedPath()` and `feedOptions()`, for one RSS feed per language with
  `@astrojs/rss` (which the site installs).
- `site-kit/markdown`: rules for Astro's Sätteri Markdown processor (`@astrojs/markdown-satteri`,
  which the site installs): `lineBreaks`, `newTabLinks`, `noRawHtml` and `figures(figure)`.
- `site-kit/headers`: `securityHeaders()`, which writes the shared security headers (a strict CSP
  among them) and every page's charset into `dist/_headers` ahead of the site's own rules. For the
  CSP, the site keeps every style and script in a file: `build: { inlineStylesheets: 'never' }` and
  `vite: { build: { assetsInlineLimit: 0 } }` in `astro.config.mjs`.
- `scripts/wordmark.py`: draws a text in Archivo Black Expanded as one SVG path in the text
  colour; with a site's `src/components/Wordmark.astro` as `<out>`, the output is the whole
  component. From a site's folder beside the kit, with the packages `requirements.txt` sets up:
  `../site-kit/.venv/bin/python -I ../site-kit/scripts/wordmark.py <Archivo-VF.ttf> <text> <out>`.
  It isn't installed into the sites.

## Look

The blocks use the site's `--paper`, `--ink` and `--ink-muted`, `--ink-faint` on a site with
language links, the drop-down or a lane menu, and these:

| Variable | Sets | Default |
|---|---|---|
| `--kit-wrap-max` | width of the header and footer rows | 72rem |
| `--kit-wrap-pad` | its side padding | 1rem |
| `--kit-header-height` | header height (at least) | 3.5rem |
| `--kit-header-z` | header stacking | 10 |
| `--kit-header-border` | line under the header | 0 |
| `--kit-header-bg` | header background | `--paper` at 85% |
| `--kit-header-blur` | blur behind the header | 12px |
| `--kit-brand-reach` | name's tap area past its letters | 0px |
| `--kit-lang-font` | language codes' font | inherit |
| `--kit-lang-size` | their size | .8125rem |
| `--kit-lang-tracking` | their letter spacing | .02em |
| `--kit-lang-gap` | space between codes | 0 |
| `--kit-lang-pad` | each code's side padding | 0 |
| `--kit-lang-min-width` | each code's minimum width | 0 |
| `--kit-lang-reach` | last code's tap area past the edge | 0px |
| `--kit-lang-underline-offset` | current code's underline gap | 4px |
| `--kit-lang-underline-thickness` | its thickness | 1px |
| `--kit-lang-hover` | a code's colour on hover | `--ink` |
| `--kit-langmenu-font` | drop-down's font | inherit |
| `--kit-langmenu-size` | its size | .8125rem |
| `--kit-langmenu-tracking` | its letter spacing | .02em |
| `--kit-langmenu-pad` | the code's side padding | 0 |
| `--kit-langmenu-reach` | the code's tap area past the edge | 0px |
| `--kit-langmenu-chevron-gap` | space between the code and its chevron | .35rem |
| `--kit-langmenu-lift` | how far the list rises into the code's tap area | 0px |
| `--kit-langmenu-width` | the list's minimum width | 8.5rem |
| `--kit-langmenu-list-pad` | the list's padding above and below | .25rem |
| `--kit-langmenu-item-pad` | each name's side padding | 1rem |
| `--kit-langmenu-bg` | the list's background | `--paper` |
| `--kit-langmenu-border` | the list's border | 1px solid `--ink-faint` |
| `--kit-langmenu-underline-offset` | current name's underline gap | 4px |
| `--kit-langmenu-underline-thickness` | its thickness | 1px |
| `--kit-langmenu-hover` | the code's and a name's colour on hover | `--ink` |
| `--kit-lane-font` | lane row's font (the picker's too) | inherit |
| `--kit-lane-size` | its size | .8125rem |
| `--kit-lane-leading` | its line height | inherit |
| `--kit-lane-tracking` | its letter spacing | normal |
| `--kit-lane-case` | its text-transform | none |
| `--kit-lane-gap` | space between lanes | 1.5rem |
| `--kit-lane-align` | the row's, the picker's label's and its list's place: `start` or `center` | start |
| `--kit-lane-border` | line under the row | 0 |
| `--kit-lane-underline-offset` | current lane's underline gap | .4em |
| `--kit-lane-underline-thickness` | its thickness (`auto`: the font's own) | 1px |
| `--kit-lane-hover` | a lane's colour on hover | `--ink` |
| `--kit-lane-picker-end` | space under the picker's open list | .5rem |
| `--kit-lane-menu-pad` | a lane menu's panel: padding above and below | .35rem |
| `--kit-lane-menu-bg` | its background | `--paper` |
| `--kit-lane-menu-border` | its border | 1px solid `--ink-faint` |
| `--kit-skip-size` | skip link's text size | .875rem |
| `--kit-pager-item-width` | each page number's minimum width | 2.25rem |
| `--kit-pager-underline-offset` | current page's underline gap | .3em |

Reach variables and `--kit-langmenu-lift` need a unit (`0px`, not `0`): they are used in `calc()`.

## Checking the sites after a change

`npm test` runs the tests (Node's own runner and Python's `unittest`; no dependency).
`python3 -I scripts/check_sites.py` builds every site before and after a change to a block,
compares the builds, prints each distinct change once with how many files share it, and runs each
site's own tests: `before`, the change, then `after` (or `after --release` once the sites install
the released tag). `compare <build A> <build B>` compares any two build folders. Its docstring says
the rest.
