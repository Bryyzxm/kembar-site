# kembar-site

The public page for kembar, and the waitlist form on it. Plain HTML and CSS, no build step, no
framework, no server.

| Path | What it is |
|---|---|
| `site/` | The deployable site. The Worker serves this folder as static assets. |
| `site-src/` | Archived glass component experiment. The current pages use native FAQ and form controls. |
| `brand/` | Mark, lockups, palette and the rules that govern them. |
| `docs/SPEC.md` | The contract the page is built against. A copy of the working document. |
| `deploy/` | How it gets published, including the is-a.dev record. |

Read `AGENTS.md` before testing anything on the live domain, `site/README.md` before editing the
page, and `brand/README.md` before changing a colour or the mark.

The page has no build step. See `site/README.md` for media provenance and local checks.
