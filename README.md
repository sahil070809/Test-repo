# Goodday Market

A responsive storefront with search, category filters, sorting, a saved basket, and checkout for pickup and payment in store. Orders reserve stock automatically. Staff can view orders and customer contact details, mark orders ready or completed, cancel and return items to stock, and adjust available quantities. Staff contact customers to confirm pickup and cancel unclaimed orders to release their stock. The site does not process online payments or send messages automatically.

## Run the demo

Use Node.js 24 or newer. Run `npm start` and open `http://127.0.0.1:3000`. Open `/staff` with access key `demo` to manage sample orders. The default demo is restricted to localhost and resets when restarted. Use sample contact details.

## Prepare a live store

For a container deployment, see the [deployment guide](deploy/README.md). You can start with an empty live catalog and add real inventory in Goodday Staff before sharing the store.

1. Copy `catalog.demo.json` to `catalog.local.json`. Set `demo` to `false`, then enter the store name, pickup instructions, a public `contact` string, currency, and actual inventory. Give each product a permanent ID, put its photo in `assets/`, and set prices in your currency’s smallest unit. Prices should include applicable taxes. Replace demo imagery and review storefront copy before publishing.
2. Run on a Node host with HTTPS and a persistent, backed-up volume. Set `NODE_ENV=production`, `HOST=0.0.0.0` when required by the host, `PORT` as directed by the host, `STORE_CONFIG` to the live catalog path, `STORE_DB` to a writable path on the volume, and `STAFF_KEY` to a randomly generated key of 32 to 256 characters. Store the key in the host’s secret manager. For a new store, run `npm run init-db` once, then start with `npm start`. For an existing store, point to the original database or restore its backup before starting. The host should rate limit `POST /api/orders` to limit automated abuse. Keep the database and backups private because they contain customer contact details.
3. Use one running instance with its persistent volume. The catalog JSON seeds categories and listings the first time this backend opens the database. Upgrading an existing store preserves orders and available stock. After import, manage listings, categories, prices, photos, and stock in the Android staff app. The web dashboard at `/staff` still supports orders and stock. Keep product IDs stable and back up SQLite using a SQLite-aware backup that includes committed data in its WAL.
4. Verify the HTTPS storefront, place a test pickup order, confirm the order is visible at `/staff`, and cancel it to return stock. Check that the displayed business contact and pickup details are correct before sharing the URL.

The application needs a Node server for ordering and inventory. Static hosting alone, including GitHub Pages, cannot run it. Sample photography is sourced from Unsplash.

## Goodday Staff for Android

Install the Goodday Staff APK on Android 8.0 or newer. In the app, enter the deployed store’s HTTPS address (without `/staff`) and the store’s staff access key. The app remembers the address and asks for the key on a new session. This APK requires the updated Node backend for creating categories, adding and editing listings, and archiving or restoring products. Demo stock and listings reset when you restart the demo server.

- **Orders** shows pickup orders, items, customer contact details and status. Use **Refresh orders** to check for new orders or move an order to Ready, Completed or Cancelled. Cancelling returns reserved stock.
- **Catalog** lets you create categories, create or edit listings, choose a photo from your phone, and change available stock. **Archive** hides an item from customers and preserves its order history. The **Archived** tab lets you restore it.

To test on a USB-connected Android device or emulator, run `npm start`, run `adb reverse tcp:3000 tcp:3000` with the device connected, and sign in to `http://127.0.0.1:3000` with key `demo`. Use sample contact details. For a live launch, use the HTTPS host setup above and back up any existing database before upgrading.

To build your own APK, install JDK 21 and Android SDK Platform 36 and Build Tools 36.0.0. Set `ANDROID_SDK_ROOT`, `GOODDAY_KEYSTORE` and `GOODDAY_KEY_ALIAS`, export `GOODDAY_KEY_PASSWORD` privately, and run `android/build-apk.sh /absolute/path/to/goodday-staff.apk`. Keep your signing key for future updates. The APK supplied for testing uses a separate build key.

## Goodday Market for customers on Android

Install the **Goodday Market** APK on Android 8.0 or newer with an up-to-date Android System WebView. It installs separately from Goodday Staff.

- **Shop** to browse, search, filter or sort products and refresh inventory.
- **Basket** saves quantities on the device. Checkout uses a contact name and phone number to reserve stock for pickup and payment at the store.
- **My orders** saves order numbers, items and totals for this store on the current device, and refreshes open orders to show when staff mark them ready, completed or cancelled. Switching stores keeps their baskets and histories separate. Clearing the app's data removes its saved history.

The provided APK opens an offline demo with sample products and practice orders. These orders stay on the device and do not appear in Goodday Staff. For real orders, deploy this source on an HTTPS Node host as described above and connect the **same store URL** in both Android apps. Customers enter the site address under **Store settings**. They do not need a staff key.

To test both apps against the demo server from a computer, start the server with `npm start`, connect the Android device, and run `adb reverse tcp:3000 tcp:3000`. In the customer app, go to **Store settings**, enter `http://127.0.0.1:3000`, and connect. Place a test order. Sign in to the staff app at the same address using `demo`, mark the order ready, and refresh **My orders** in the customer app. Use sample contact details.

To build a store-specific APK, set up the Android SDK and signing variables listed above, set `GOODDAY_STORE_URL` to the store's HTTPS origin, and run `android-customer/build-apk.sh /absolute/path/to/goodday-market.apk`. Leave `GOODDAY_STORE_URL` unset to start in the offline demo.
