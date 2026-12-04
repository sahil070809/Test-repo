# Goodday Market

A responsive storefront with search, category filters, sorting, a saved basket, and checkout for pickup and payment in store. Orders reserve stock automatically. Staff can view orders and customer contact details, mark orders ready or completed, cancel and return items to stock, and adjust available quantities. Staff contact customers to confirm pickup and cancel unclaimed orders to release their stock. The site does not process online payments or send messages automatically.

## Run the demo

Use Node.js 24 or newer. Run `npm start` and open `http://127.0.0.1:3000`. Open `/staff` with access key `demo` to manage sample orders. The default demo is restricted to localhost and resets when restarted. Use sample contact details.

## Prepare a live store

1. Copy `catalog.demo.json` to `catalog.local.json`. Set `demo` to `false`, then enter the store name, pickup instructions, a public `contact` string, currency, and actual inventory. Give each product a permanent ID, put its photo in `assets/`, and set prices in your currency’s smallest unit. Prices should include applicable taxes. Replace demo imagery and review storefront copy before publishing.
2. Run on a Node host with HTTPS and a persistent, backed-up volume. Set `NODE_ENV=production`, `HOST=0.0.0.0` when required by the host, `PORT` as directed by the host, `STORE_CONFIG` to the live catalog path, `STORE_DB` to a writable path on the volume, and `STAFF_KEY` to a randomly generated key of 32 to 256 characters. Store the key in the host’s secret manager. For a new store, run `npm run init-db` once, then start with `npm start`. For an existing store, point to the original database or restore its backup before starting. The host should rate limit `POST /api/orders` to limit automated abuse. Keep the database and backups private because they contain customer contact details.
3. Use one running instance with its persistent volume. The catalog’s `stock` is the opening quantity for each new product ID. Use `/staff` to adjust existing stock, including after a catalog update or restart. Restart the service for catalog and price updates. Keep product IDs stable and back up SQLite using a SQLite-aware backup that includes committed data in its WAL.
4. Verify the HTTPS storefront, place a test pickup order, confirm the order is visible at `/staff`, and cancel it to return stock. Check that the displayed business contact and pickup details are correct before sharing the URL.

The application needs a Node server for ordering and inventory. Static hosting alone, including GitHub Pages, cannot run it. Sample photography is sourced from Unsplash.
