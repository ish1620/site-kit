// Headers for every site. Call securityHeaders() in astro.config.mjs integrations; after the
// build, it writes the shared rules to dist/_headers ahead of the site's own rules (caching,
// ! removals): the security headers on every address and the charset on every page. It stops
// if a site rule sets a header the shared rules already set there.

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Referrer-Policy stays strict-origin-when-cross-origin: Random (src/random.js) reads the page
// visited before from a same-site referrer, and langRedirect (src/routes.js) tells a visitor who
// came from this site by it. test/headers.test.js pins the value.
const SECURITY = `# Written by site-kit's securityHeaders() (src/headers.js) ahead of the site's own rules.
# Security headers, applied by Cloudflare (Workers static assets read this file).
/*
  # Everything comes from the site itself: no inline styles or scripts (astro.config.mjs keeps them
  # in files), no data: images, no forms. One exception: Cloudflare's Web Analytics, which
  # Cloudflare adds to every page. Its script loads from a versioned path below /beacon.min.js/ (a
  # source path without a slash at its end would match that exact path only). It reports to the
  # site's own /cdn-cgi/rum: connect-src 'self' allows that, and any other request to the site.
  # Whatever else Cloudflare adds is judged by its address: an inline script, or one from another
  # host, is blocked; a script it serves from the site's own address (/cdn-cgi/) passes as 'self'.
  Content-Security-Policy: default-src 'none'; script-src 'self' https://static.cloudflareinsights.com/beacon.min.js/; connect-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
  Cross-Origin-Opener-Policy: same-origin
  # Other sites can't embed this site's files (hotlinking); a site lifts it for one path with
  # "! Cross-Origin-Resource-Policy" in its own _headers.
  Cross-Origin-Resource-Policy: same-origin
  # HTTPS only: browsers that have visited once never try plain http:// again (1 year).
  # http:// itself is redirected by Cloudflare's "Always Use HTTPS" setting.
  Strict-Transport-Security: max-age=31536000; includeSubDomains
`;

// A page is an address ending in a slash (every site builds its pages that way), so these two
// rules reach every page and nothing else: no style, script, feed or image. Cloudflare's local
// server names the charset by itself, so only a deployed page shows what they change.
// test/headers.test.js pins both rules.
const CHARSET = `# A page names its charset here as well as in <meta charset>, for a client that reads only
# the header: Cloudflare serves text/html without one. Not reached: a 404 at an address that
# does not end in a slash.
/
  Content-Type: text/html; charset=utf-8
/*/
  Content-Type: text/html; charset=utf-8
`;

const BLOCK = SECURITY + CHARSET;

// The names of the headers a part of the block sets, in lower case.
const headersIn = (rules) =>
  new Set(
    rules
      .split(/\r?\n/)
      .filter((line) => /^\s+[^#\s!]/.test(line) && line.includes(':'))
      .map((line) => line.slice(0, line.indexOf(':')).trim().toLowerCase()),
  );
const ON_EVERY_ADDRESS = headersIn(SECURITY);
const ON_EVERY_PAGE = headersIn(CHARSET);

// A line of a site's rules, read as Cloudflare reads it: trimmed first, so indentation decides
// nothing; then an address when it starts with a slash or with a scheme and ://.
const IS_ADDRESS = /^([^\s]+:\/\/|\/)/;

// An address reaches pages when it ends in a slash, or in a splat, which matches anything. It is
// judged as written: a form Cloudflare rewrites before matching (a host with no path, a query,
// dot segments) is not rewritten here.
const reachesPages = (address) => address.endsWith('/') || address.endsWith('*');

function checkOverrides(text) {
  let address = '(no address)';
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (IS_ADDRESS.test(line)) {
      address = line;
      continue;
    }
    const colon = line.indexOf(':');
    if (colon === -1) continue; // a removal (! Name), which a site may make
    const name = line.slice(0, colon).trim();
    const lower = name.toLowerCase();
    if (ON_EVERY_ADDRESS.has(lower)) {
      throw new Error(
        `site _headers sets "${name}" on "${address}", which is already set by site-kit's securityHeaders()`,
      );
    }
    if (ON_EVERY_PAGE.has(lower) && reachesPages(address)) {
      throw new Error(
        `site _headers sets "${name}" on "${address}", which reaches pages (it ends in a slash or a splat), where site-kit's securityHeaders() already sets it`,
      );
    }
  }
}

export function securityHeaders() {
  return {
    name: 'site-kit/security-headers',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        const headersPath = path.join(fileURLToPath(dir), '_headers');
        let existing = '';
        try {
          existing = await readFile(headersPath, 'utf8');
        } catch (err) {
          if (err.code !== 'ENOENT') throw err;
        }
        const hasContent = existing.trim().length > 0;
        if (hasContent) checkOverrides(existing);
        const out = hasContent ? `${BLOCK}\n${existing}` : BLOCK;
        await writeFile(headersPath, out, 'utf8');
      },
    },
  };
}
