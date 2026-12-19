# site-src

Historical experiment. The comparison landing page uses native controls and no longer
includes the glass markers. The script skips pages without markers.

The two Liquid Glass islands on the landing page: the FAQ accordion and the early-access field
and button. The deployed site has no build step, so the build output is committed under
`site/assets/glass/` and the tags in both pages are rewritten by the build.

```
cd site-src
npm install
npm run build
```

`npm run build` runs Vite (into `../site/assets/glass`, with a manifest) and then
`scripts/write-tags.mjs`, which replaces whatever is between `<!-- glass:start -->` and
`<!-- glass:end -->` in `site/index.html` and `site/id/index.html` with the hashed entry.

| Path | What it is |
|---|---|
| `src/glass.tsx` | The entry. Stays tiny: waits for the FAQ or the band to come near the viewport, then imports the island. |
| `src/mount.tsx` | The island. Turns the native FAQ into `GlassAccordion` and swaps the form's field and button. |
| `src/styles.css` | Tailwind imports, plus the wrappers and the soft glow the glass bends. |
| `src/components/liquid-glass/` | Upstream Liquid Glass components, copied verbatim (MIT). Do not edit them; read [their docs](https://liquidglass.onemorethink.dev/docs) and pass props and classes instead. |
| `scripts/write-tags.mjs` | Reads the Vite manifest and writes the tags into both pages. |
| `vite.config.ts` | One lazy entry, hashed names, base `/assets/glass/` so the preload helper resolves its chunks. |

Everything degrades: the native FAQ and the plain form are what the pages ship, and they stay
whenever there is no JavaScript, no WebGL2, or the island fails. See `../site/README.md`.
