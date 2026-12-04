"use strict";

const { cpSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const root = join(__dirname, "..");
const destination = process.argv[2];
const storefront = join(destination, "storefront");
const origin = (process.env.GOODDAY_STORE_URL || "").trim();
if (origin) {
  const url = new URL(origin);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("GOODDAY_STORE_URL must be an HTTPS store origin.");
  }
  writeFileSync(join(destination, "store-origin.txt"), url.origin);
}
const html = readFileSync(join(root, "index.html"), "utf8");
const script = '<script src="store-ui.js" defer></script>';
if (!html.includes(script)) throw new Error("Storefront script tag not found.");
writeFileSync(
  join(storefront, "index.html"),
  html
    .replace(
      /\s*<link[^>]+(?:fonts\.googleapis\.com|fonts\.gstatic\.com)[^>]*>/g,
      "",
    )
    .replace(
      script,
      '<link rel="stylesheet" href="customer.css" />\n    ' +
        script +
        '\n    <script src="customer.js" defer></script>',
    ),
);
for (const name of [
  "styles.css",
  "store-ui.js",
  "app.js",
  "assets",
  "catalog.demo.json",
]) {
  cpSync(join(root, name), join(storefront, name), { recursive: true });
}
for (const name of ["customer.css", "customer.js"]) {
  cpSync(join(__dirname, "web", name), join(storefront, name));
}
