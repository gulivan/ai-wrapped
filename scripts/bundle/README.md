# AI Wrapped — offline bundle

Make the full AI Wrapped (stories, animations, music) with no install and no
network. Works on Linux x64, macOS and Windows: anything with Python 3 or Node 18+
and a browser.

```sh
python3 generate.py wrapped.json            # or: node generate.mjs wrapped.json
# -> ai-wrapped.html: open it in a browser (works from file://, offline)
```

- `wrapped.json` follows `schema.json`. Start from `examples/chatgpt-partial.json`
  (a ChatGPT history with only some numbers known) or `examples/full.json`.
- Every number is optional. Leave out what you don't know; it's never shown as 0.
- `node generate.mjs wrapped.json --check` validates and prints warnings.
- `--link` prints an `https://ai-wrapped.com/import#z=…` link instead. The data sits
  after `#`, so opening it doesn't send it anywhere; it's published only if the
  user presses Publish on the page and confirms.

Nothing here talks to the network. The HTML file inlines its code, styles and
font; music is synthesized in the browser.

Licenses: AI Wrapped is MIT (`LICENSE`). Archivo font: SIL OFL 1.1 (`OFL.txt`).
Backgrounds and text effects from React Bits (`REACT-BITS-LICENSE.md`).
