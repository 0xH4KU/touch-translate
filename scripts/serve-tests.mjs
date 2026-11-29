import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, extname, sep } from "node:path";
import { buildUserscript } from "./build.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const port = Number(process.argv[2] || 8765);
const types = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml; charset=utf-8",
  ".webp": "image/webp",
};
const liveScripts = {
  "/live/touch-image-translate.user.js": "image",
  "/live/touch-translate.user.js": "text",
  "/live/touch-youtube-translate.user.js": "youtube",
};
createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (Object.hasOwn(liveScripts, pathname)) {
      const code = await buildUserscript(liveScripts[pathname]);
      res.setHeader("Content-Type", "text/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(code);
      return;
    }
    const path = resolve(root, `.${pathname}`);
    if (!path.startsWith(root.endsWith(sep) ? root : root + sep)) throw new Error("Invalid path");
    res.setHeader("Content-Type", types[extname(path)] || "text/plain; charset=utf-8");
    res.end(await readFile(path));
  } catch {
    res.writeHead(404); res.end("Not found");
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`Browser checks: http://127.0.0.1:${port}/test/browser.html`);
  console.log(`Image UI preview: http://127.0.0.1:${port}/test/image-ui-preview.html`);
});
