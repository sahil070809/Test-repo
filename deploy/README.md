# Launch Goodday Market

The website, Goodday Market customer app and Goodday Staff app share one backend. The two APKs in the launch bundle run independently on Android and connect to that backend over HTTPS.

## Configure the store

1. Copy `deploy/catalog.live.template.json` and fill in the currency as a three-letter code, the pickup address and hours in `pickup`, and the public contact details in `contact`. Open with an empty catalog and add real inventory in Goodday Staff before sharing the store. You can also provide opening products in the configuration.
2. Generate a staff access key with a password manager and save it as the host secret `STAFF_KEY`. Use 32 to 256 printable characters with no spaces. Enter the same key in Goodday Staff. Customers only need the store URL.
3. Use one backend instance with a backed-up persistent volume at `/data`. Back up an existing SQLite store before moving it, and restore it to `/data/store.sqlite` before starting the new service. Keep the database and backups private.

## Start the backend

For local Docker or a Docker host, build the image from the source root with `docker build -t goodday-market .`. Mount a volume writable by the image’s `node` user at `/data`. Set `STORE_CONFIG` to the location of the completed catalog in the container, or set `STORE_CATALOG_JSON` to its JSON contents. Inject `STAFF_KEY` through your host's secret manager. The image listens on port 3000 by default or the host's `PORT` when provided.

For a new store, run the container once with `init-db` as its argument, using the same volume and configuration as the serving instance. Start the serving instance with no argument. Put it behind HTTPS and configure rate limits on `POST /api/orders` before opening to customers.

If using Railway, create a service with a volume at `/data`, set `STORE_CATALOG_JSON` and `STAFF_KEY` in the service variables, and set `RAILWAY_RUN_UID=0` for [Railway’s volume permissions](https://docs.railway.com/volumes#permissions). Link the CLI to that service and run `railway up` from the backend directory, following the [Railway CLI reference](https://docs.railway.com/cli/up). On a brand-new database only, set `GOODDAY_INIT_NEW_DB=1` for the first start. The launcher checks for the volume before initializing. Remove the variable after the first successful start. Keep one replica and create an [HTTPS domain](https://docs.railway.com/networking/public-networking) targeting the service port. Review the service and volume charges in your account before creating resources.

## Connect both apps

1. In Goodday Staff, sign in using the backend's HTTPS address and your staff key. Add the first products and confirm their price and available stock.
2. In the customer app, open **Store settings**, enter the same HTTPS address without a page path, and tap **Connect**.
3. Place one pickup order with test contact details. In Goodday Staff, confirm the order and mark it ready. In the customer app, verify **My orders** shows **Ready**. Then cancel the order in Goodday Staff and verify the customer's status changes and the reserved inventory returns.
4. Review the public storefront and share the customer app and store address when you're ready to accept pickup orders.
