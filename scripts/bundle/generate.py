#!/usr/bin/env python3
"""AI Wrapped, offline: turn a wrapped JSON (schema.json) into one HTML file.

    python3 generate.py wrapped.json                 # writes ai-wrapped.html
    python3 generate.py wrapped.json -o my.html
    python3 generate.py wrapped.json --link          # prints an ai-wrapped.com/import link

Standard library only, no network. The HTML file plays offline (open it in a
browser); the full checks run when it opens. Publishing happens only on
ai-wrapped.com, after you open the --link and confirm there.
"""
import argparse, base64, json, os, sys, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
MARKER = "<!--aiw-data-->"


def embed(value):
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    for a, b in (("<", "\\u003c"), (">", "\\u003e"), ("&", "\\u0026"), ("\u2028", "\\u2028"), ("\u2029", "\\u2029")):
        text = text.replace(a, b)
    return text


def main():
    parser = argparse.ArgumentParser(description="Make an offline AI Wrapped HTML file.")
    parser.add_argument("input", help="wrapped JSON file ('-' for stdin)")
    parser.add_argument("-o", "--output", default="ai-wrapped.html")
    parser.add_argument("--link", action="store_true", help="print an ai-wrapped.com/import link instead")
    args = parser.parse_args()

    try:
        raw = sys.stdin.read() if args.input == "-" else open(args.input, encoding="utf-8").read()
        data = json.loads(raw)
    except (OSError, ValueError) as error:
        sys.exit(f"Couldn't read the JSON: {error}")
    if not isinstance(data, dict):
        sys.exit("The JSON must be an object (see schema.json).")
    if data.get("aiw", 1) != 1:
        sys.exit('Unsupported "aiw" version (expected 1).')

    if args.link:
        packed = base64.urlsafe_b64encode(zlib.compress(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), 9))
        print("https://ai-wrapped.com/import#z=" + packed.decode().rstrip("="))
        return

    with open(os.path.join(HERE, "wrapped.html"), encoding="utf-8") as f:
        template = f.read()
    if MARKER not in template:
        sys.exit("wrapped.html is missing its data marker; download the bundle again.")
    html = template.replace(MARKER, '<script type="application/json" id="aiw-data">' + embed(data) + "</script>", 1)
    with open(args.output, "w", encoding="utf-8") as f:
        f.write(html)
    print(f"Wrote {args.output} ({len(html.encode('utf-8')) // 1024} KB). Open it in a browser.")


if __name__ == "__main__":
    main()
