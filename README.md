# kembar-site

The public page for kembar, and the waitlist form on it. Plain HTML and CSS, no build step, no
framework, no server.

| Path | What it is |
|---|---|
| `site/` | The deployable site. The Worker serves this folder as static assets. |
| `site-src/` | Source for the two glass islands on the page (FAQ and form). Its build writes hashed files into `site/assets/glass/`; the deployed site needs no build step. |
| `brand/` | Mark, lockups, palette and the rules that govern them. |
| `docs/SPEC.md` | The contract the page is built against. A copy of the working document. |
| `deploy/` | How it gets published, including the is-a.dev record. |

Read `site/README.md` before editing the page, and `brand/README.md` before changing a colour or the
mark.

## Measured

See `site/README.md`. The page was rewritten on 15 Nov 2026 and has not been re-measured since; the
numbers recorded there belong to the version before it.
