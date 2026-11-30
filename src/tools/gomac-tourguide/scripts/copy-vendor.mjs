import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public", "vendor");
const imagesOutDir = join(outDir, "images");
mkdirSync(imagesOutDir, { recursive: true });

const files = [
  ["node_modules/marked/lib/marked.umd.js", "marked.umd.js"],
  ["node_modules/dompurify/dist/purify.min.js", "purify.min.js"],
  ["node_modules/leaflet/dist/leaflet.js", "leaflet.js"],
  ["node_modules/leaflet/dist/leaflet.css", "leaflet.css"],
];

for (const [src, dst] of files) {
  copyFileSync(join(root, src), join(outDir, dst));
}

const leafletImagesDir = join(root, "node_modules", "leaflet", "dist", "images");
for (const entry of readdirSync(leafletImagesDir, { withFileTypes: true })) {
  if (entry.isFile()) {
    copyFileSync(join(leafletImagesDir, entry.name), join(imagesOutDir, entry.name));
  }
}
