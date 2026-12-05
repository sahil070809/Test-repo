"use strict";

const { createHash, randomUUID, timingSafeEqual } = require("node:crypto");
const { readFileSync, mkdirSync, openSync, closeSync } = require("node:fs");
const { createServer } = require("node:http");
const { dirname, join, resolve } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { createStaffCatalog } = require("./staff-catalog");

const demoPath = join(__dirname, "catalog.demo.json");
const catalog = JSON.parse(
  readFileSync(process.env.STORE_CONFIG || demoPath, "utf8"),
);
const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 3000);
const staffKey = process.env.STAFF_KEY || (catalog.demo === true ? "demo" : "");
const databasePath =
  process.env.STORE_DB || (catalog.demo === true ? ":memory:" : "");
const validText = (value, max) =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;
const validStock = (value) =>
  Number.isInteger(value) && value >= 0 && value <= 1000000;
const productIdPattern = /^[a-z0-9][a-z0-9-]{0,47}$/;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const imagePattern = /^assets\/[a-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i;

if (
  !validText(catalog.name, 90) ||
  !validText(catalog.pickup, 250) ||
  typeof catalog.currency !== "string" ||
  !/^[A-Z]{3}$/.test(catalog.currency) ||
  typeof catalog.demo !== "boolean" ||
  !Array.isArray(catalog.products) ||
  (catalog.demo && !catalog.products.length) ||
  catalog.products.length > 500
) {
  throw new Error(
    "Provide a valid store name, pickup instructions, currency, demo flag and catalog.",
  );
}

if (catalog.demo) {
  if (
    process.env.NODE_ENV === "production" ||
    !["127.0.0.1", "localhost", "::1"].includes(host)
  ) {
    throw new Error("The demo store can only run on localhost in development.");
  }
} else if (
  staffKey.length < 32 ||
  !databasePath ||
  databasePath === ":memory:" ||
  !validText(catalog.contact, 150)
) {
  throw new Error(
    "Live mode requires a staff key of at least 32 characters, a persistent database path and store contact.",
  );
}

const products = new Map();
for (const entry of catalog.products) {
  const { id, name, category, unit, priceMinor, image, stock } = entry;
  if (
    typeof id !== "string" ||
    !productIdPattern.test(id) ||
    products.has(id) ||
    !validText(name, 120) ||
    !validText(category, 52) ||
    category === "All" ||
    !validText(unit, 80) ||
    !Number.isInteger(priceMinor) ||
    priceMinor < 1 ||
    priceMinor > 10000000 ||
    typeof image !== "string" ||
    !imagePattern.test(image) ||
    !validStock(stock)
  ) {
    throw new Error(
      "Invalid catalog entry. Check IDs, prices, categories, local images and opening stock.",
    );
  }
  readFileSync(join(__dirname, image));
  products.set(id, { id, name, category, unit, priceMinor, image, stock });
}

const initialize = process.argv.includes("--init-db");
if (initialize && catalog.demo)
  throw new Error("Use a live catalog to initialize a store database.");
if (initialize) {
  mkdirSync(dirname(resolve(databasePath)), { recursive: true });
  closeSync(openSync(databasePath, "wx", 0o600));
} else if (!catalog.demo) {
  try {
    closeSync(openSync(databasePath, "r+"));
  } catch (error) {
    throw new Error(
      "Open the existing store database. For a new store, run npm run init-db once.",
      { cause: error },
    );
  }
}

const db = new DatabaseSync(databasePath);
db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");
if (initialize || catalog.demo)
  db.exec(`
  BEGIN IMMEDIATE;
  CREATE TABLE IF NOT EXISTS stock (id TEXT PRIMARY KEY, quantity INTEGER NOT NULL CHECK(quantity >= 0));
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY, request_id TEXT UNIQUE NOT NULL, request_hash TEXT NOT NULL,
    customer_name TEXT NOT NULL, phone TEXT NOT NULL, items TEXT NOT NULL,
    total INTEGER NOT NULL, currency TEXT NOT NULL, pickup TEXT NOT NULL,
    status TEXT NOT NULL, created_at TEXT NOT NULL
  );
  COMMIT;
`);

const adjustStock = db.prepare(
  "UPDATE stock SET quantity = quantity + ? WHERE id = ?",
);
const replaceStock = db.prepare(
  "UPDATE stock SET quantity = ? WHERE id = ? AND quantity = ?",
);
const priorOrder = db.prepare("SELECT * FROM orders WHERE request_id = ?");
const orderById = db.prepare("SELECT * FROM orders WHERE id = ?");
const orderForCustomer = db.prepare(
  "SELECT id, total, pickup, currency, status FROM orders WHERE id = ? AND request_id = ?",
);
const listOrders = db.prepare(
  "SELECT * FROM orders ORDER BY created_at DESC, id DESC LIMIT 51 OFFSET ?",
);
const updateOrder = db.prepare("UPDATE orders SET status = ? WHERE id = ?");
const insertOrder = db.prepare(
  "INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
);

function transaction(work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const staffCatalog = createStaffCatalog({
  db,
  seeds: products.values(),
  transaction,
  validText,
  validStock,
  RequestError,
});

async function jsonBody(request, limit = 48 * 1024) {
  if (
    !/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] || "")
  ) {
    throw new RequestError(415, "Send JSON.");
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > limit) throw new RequestError(413, "Request is too large.");
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks));
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {
    // Invalid JSON is reported below.
  }
  throw new RequestError(400, "Invalid request.");
}

function orderReceipt(row) {
  return {
    id: row.id,
    total: row.total,
    pickup: row.pickup,
    currency: row.currency,
    status: row.status,
  };
}

function placeOrder(body) {
  const { requestId, items } = body;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const digits = phone.replace(/\D/g, "");
  if (
    !validText(name, 100) ||
    phone.length > 24 ||
    !/^\+?[0-9 ().-]+$/.test(phone) ||
    digits.length < 7 ||
    digits.length > 15
  ) {
    throw new RequestError(400, "Enter a contact name and valid phone number.");
  }
  if (
    typeof requestId !== "string" ||
    !uuidPattern.test(requestId) ||
    !Array.isArray(items) ||
    items.length < 1 ||
    items.length > 100
  ) {
    throw new RequestError(
      400,
      "Your basket is empty or contains too many different products.",
    );
  }

  const requested = new Map();
  for (const item of items) {
    if (
      !item ||
      typeof item.id !== "string" ||
      !productIdPattern.test(item.id) ||
      requested.has(item.id) ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 999 ||
      !Number.isInteger(item.priceMinor)
    ) {
      throw new RequestError(400, "One of the basket items is invalid.");
    }
    requested.set(item.id, [item.id, item.quantity, item.priceMinor]);
  }
  const lines = [...requested.values()].sort(([a], [b]) => a.localeCompare(b));
  const requestHash = createHash("sha256")
    .update(JSON.stringify([name, phone, lines]))
    .digest("hex");

  return transaction(() => {
    const previous = priorOrder.get(requestId);
    if (previous) {
      if (previous.request_hash !== requestHash) {
        throw new RequestError(
          422,
          "This order is already on file. Enter the original name and phone number to see its status.",
        );
      }
      return orderReceipt(previous);
    }

    const orderItems = lines.map(([id, quantity, priceMinor]) => {
      const product = staffCatalog.get(id);
      if (!product?.active || product.stock < quantity) {
        throw new RequestError(
          409,
          `${product?.name || "An item"} no longer has enough stock. Review your basket.`,
        );
      }
      if (product.priceMinor !== priceMinor) {
        throw new RequestError(
          409,
          `The price for ${product.name} changed. Review your basket.`,
        );
      }
      return { id, name: product.name, quantity, priceMinor };
    });
    const total = orderItems.reduce(
      (sum, item) => sum + item.quantity * item.priceMinor,
      0,
    );
    const id = randomUUID();
    for (const item of orderItems) adjustStock.run(-item.quantity, item.id);
    insertOrder.run(
      id,
      requestId,
      requestHash,
      name,
      phone,
      JSON.stringify(orderItems),
      total,
      catalog.currency,
      catalog.pickup,
      "Pending",
      new Date().toISOString(),
    );
    return orderReceipt(orderById.get(id));
  });
}

const allowedTransitions = {
  Pending: ["Ready", "Cancelled"],
  Ready: ["Completed", "Cancelled"],
  Completed: [],
  Cancelled: [],
};

function changeOrder(id, status) {
  transaction(() => {
    const order = orderById.get(id);
    if (!order) throw new RequestError(404, "Order not found.");
    if (order.status === status) return;
    if (!allowedTransitions[order.status].includes(status)) {
      throw new RequestError(409, "That status change is no longer available.");
    }
    if (status === "Cancelled") {
      for (const item of JSON.parse(order.items))
        adjustStock.run(item.quantity, item.id);
    }
    updateOrder.run(status, id);
  });
}

function requireStaff(request) {
  const auth = createHash("sha256")
    .update(request.headers.authorization || "")
    .digest();
  const expected = createHash("sha256").update(`Bearer ${staffKey}`).digest();
  if (!timingSafeEqual(auth, expected))
    throw new RequestError(401, "Enter a valid staff access key.");
}

const files = new Map([
  ["/", ["index.html", "text/html"]],
  ["/index.html", ["index.html", "text/html"]],
  ["/app.js", ["app.js", "text/javascript"]],
  ["/styles.css", ["styles.css", "text/css"]],
  ["/staff", ["staff.html", "text/html"]],
  ["/staff.js", ["staff.js", "text/javascript"]],
  ["/store-ui.js", ["store-ui.js", "text/javascript"]],
]);
const imageTypes = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
const json = (response, data, status = 200) => {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(data));
};

async function handle(request, response) {
  const { pathname, searchParams } = new URL(request.url, "http://localhost");
  const method = request.method;
  if (pathname === "/api/store" && method === "GET") {
    const { demo, name, pickup, currency, contact } = catalog;
    return json(response, {
      demo,
      name,
      pickup,
      currency,
      contact,
      products: staffCatalog
        .list()
        .map(({ id, name, category, unit, priceMinor, image, stock }) => ({
          id,
          name,
          category,
          unit,
          priceMinor,
          image,
          stock,
        })),
    });
  }
  if (pathname === "/api/orders" && method === "POST") {
    return json(response, placeOrder(await jsonBody(request)), 201);
  }
  const receiptId = pathname.match(/^\/api\/orders\/([^/]+)\/status$/)?.[1];
  if (receiptId && method === "GET") {
    const key = (request.headers.authorization || "").match(
      /^Bearer (\S+)$/,
    )?.[1];
    const receipt =
      uuidPattern.test(receiptId) && key && uuidPattern.test(key)
        ? orderForCustomer.get(receiptId, key)
        : undefined;
    if (!receipt) throw new RequestError(404, "Order not found.");
    return json(response, orderReceipt(receipt));
  }
  if (pathname.startsWith("/api/staff/")) {
    requireStaff(request);
    if (pathname === "/api/staff/orders" && method === "GET") {
      const offset = Number(searchParams.get("offset") || 0);
      if (!Number.isSafeInteger(offset) || offset < 0)
        throw new RequestError(400, "Invalid page.");
      const rows = listOrders.all(offset);
      const orders = rows
        .slice(0, 50)
        .map(
          ({
            id,
            customer_name,
            phone,
            items,
            total,
            currency,
            pickup,
            status,
            created_at,
          }) => ({
            id,
            name: customer_name,
            phone,
            items: JSON.parse(items),
            total,
            currency,
            pickup,
            status,
            createdAt: created_at,
            next: allowedTransitions[status],
          }),
        );
      return json(response, { orders, hasMore: rows.length > 50 });
    }
    if (pathname === "/api/staff/catalog" && method === "GET") {
      return json(response, {
        products: staffCatalog.list(
          searchParams.get("includeArchived") === "1",
        ),
        categories: staffCatalog.categories(),
        currency: catalog.currency,
      });
    }
    if (pathname === "/api/staff/categories" && method === "POST") {
      return json(
        response,
        staffCatalog.addCategory(await jsonBody(request)),
        201,
      );
    }
    if (pathname === "/api/staff/catalog" && method === "POST") {
      const body = await jsonBody(request, 704 * 1024);
      if (typeof body.id !== "string" || !productIdPattern.test(body.id))
        throw new RequestError(400, "Invalid listing ID.");
      return json(response, staffCatalog.save(body.id, body, true), 201);
    }
    const listingMatch = pathname.match(
      /^\/api\/staff\/catalog\/([a-z0-9-]+)$/,
    );
    if (listingMatch && method === "PATCH") {
      const body = await jsonBody(request, 704 * 1024);
      return json(response, staffCatalog.save(listingMatch[1], body, false));
    }
    const orderMatch = pathname.match(
      /^\/api\/staff\/orders\/([0-9a-f-]{36})$/,
    );
    if (orderMatch && method === "PATCH") {
      const { status } = await jsonBody(request);
      changeOrder(orderMatch[1], status);
      return json(response, { ok: true });
    }
    const stockMatch = pathname.match(/^\/api\/staff\/stock\/([a-z0-9-]+)$/);
    if (stockMatch && method === "PATCH") {
      const { quantity, expected } = await jsonBody(request);
      if (!staffCatalog.get(stockMatch[1]))
        throw new RequestError(404, "Product not found.");
      if (!validStock(quantity) || !Number.isInteger(expected))
        throw new RequestError(
          400,
          "Enter a whole stock quantity from 0 to 1,000,000.",
        );
      if (!replaceStock.run(quantity, stockMatch[1], expected).changes) {
        throw new RequestError(
          409,
          "Stock changed while you were editing it. Refresh and try again.",
        );
      }
      return json(response, { ok: true });
    }
  }
  if (method !== "GET" && method !== "HEAD")
    throw new RequestError(404, "Page not found.");
  if (pathname.startsWith("/catalog-photos/")) {
    const photo = staffCatalog.photo(pathname);
    if (!photo) throw new RequestError(404, "Photo not found.");
    response.writeHead(200, {
      "Content-Type": "image/jpeg",
      "Content-Length": photo.length,
    });
    return response.end(method === "HEAD" ? undefined : photo);
  }
  const asset = pathname.slice(1);
  const file =
    files.get(pathname) ||
    (imagePattern.test(asset) && [
      asset,
      imageTypes[asset.split(".").pop().toLowerCase()],
    ]);
  if (!file) throw new RequestError(404, "Page not found.");
  let bytes;
  try {
    bytes = readFileSync(join(__dirname, file[0]));
  } catch (error) {
    if (error.code === "ENOENT") throw new RequestError(404, "File not found.");
    throw error;
  }
  response.writeHead(200, {
    "Content-Type": file[1],
    "Content-Length": bytes.length,
  });
  response.end(method === "HEAD" ? undefined : bytes);
}

if (initialize) {
  db.close();
  console.log("Store database initialized.");
  process.exit(0);
}

createServer((request, response) => {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  handle(request, response).catch((error) => {
    if (error instanceof RequestError)
      return json(response, { error: error.message }, error.status);
    console.error("Store request failed:", error.code || error.name);
    if (!response.headersSent)
      json(
        response,
        { error: "The store is temporarily unavailable. Try again." },
        500,
      );
    else response.end();
  });
}).listen(port, host, () =>
  console.log(`Goodday Market listening on port ${port}`),
);
