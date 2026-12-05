// Renders the site's default link preview (/og.png) from the demo wrapped, in
// the same collectible-card style as share previews.
import { renderCard } from "../server/ogCard";
import { decodeShareData } from "../src/shared/shareData";

const demo = decodeShareData((await Bun.file(new URL("../src/site/public/demo.txt", import.meta.url)).text()).trim());
if (!demo) throw new Error("demo.txt didn't decode");
await Bun.write(new URL("../src/site/public/og.png", import.meta.url), await renderCard(demo));
console.log("wrote src/site/public/og.png");
