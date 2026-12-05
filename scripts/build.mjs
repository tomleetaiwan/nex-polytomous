import { build } from "esbuild";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const stylesheet = await readFile(resolve(root, "src", "styles.css"), "utf8");
const license = await readFile(resolve(root, "LICENSE"), "utf8");
const notices = `${license}\nVisual style adapted from nex-viewer.\nCopyright (c) 2026 tomleetaiwan\n${license.slice(license.indexOf("Permission"))}`;
const bundled = await build({
  entryPoints: [resolve(root, "src", "app.ts")],
  bundle: true,
  write: false,
  format: "iife",
  target: "es2022",
  minify: true,
  legalComments: "inline",
  define: {
    __APP_STYLES__: JSON.stringify(stylesheet),
    __LICENSE_TEXT__: JSON.stringify(notices),
  },
});
const theme = await build({
  entryPoints: [resolve(root, "src", "theme.ts")],
  bundle: true,
  write: false,
  format: "iife",
  target: "es2022",
  minify: true,
});
const script = bundled.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const startup = theme.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const html = `<!DOCTYPE html>
<!-- ${notices.replace(/--/g, "- -")} -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>NEXUS Polytomous Key Generator</title>
<script>${startup}</script>
<style>${stylesheet}</style>
</head>
<body>
<main id="app" class="shell"></main>
<noscript>This offline application requires JavaScript. 此離線應用程式需要啟用 JavaScript。</noscript>
<script>${script}</script>
</body>
</html>
`;
await mkdir(resolve(root, "dist"), { recursive: true });
await writeFile(resolve(root, "dist", "nex-polytomous.html"), html, "utf8");
console.log(`Built dist\\nex-polytomous.html (${Buffer.byteLength(html)} bytes)`);
