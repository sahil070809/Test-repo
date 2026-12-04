"use strict";

const { createHash } = require("node:crypto");

const uploadedPhoto = /^\/catalog-photos\/([0-9a-f]{64})\.jpg$/;
const fallbackPhoto = "assets/pantry.jpg";

function createStaffCatalog({
  db,
  seeds,
  transaction,
  validText,
  validStock,
  RequestError,
}) {
  db.exec("PRAGMA foreign_keys = ON;");
  const { user_version: version } = db.prepare("PRAGMA user_version").get();
  if (version === 0) {
    transaction(() => {
      db.exec(`
        CREATE TABLE catalog_categories (name TEXT PRIMARY KEY COLLATE NOCASE);
        CREATE TABLE catalog_products (
          id TEXT PRIMARY KEY REFERENCES stock(id),
          name TEXT NOT NULL,
          category TEXT NOT NULL REFERENCES catalog_categories(name) ON UPDATE CASCADE,
          unit TEXT NOT NULL,
          priceMinor INTEGER NOT NULL,
          image TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
          revision INTEGER NOT NULL DEFAULT 1
        );
        CREATE TABLE catalog_photos (id TEXT PRIMARY KEY, bytes BLOB NOT NULL);
      `);
      const seedCategory = db.prepare(
        "INSERT OR IGNORE INTO catalog_categories VALUES (?)",
      );
      const seedStock = db.prepare("INSERT OR IGNORE INTO stock VALUES (?, ?)");
      const seedProduct = db.prepare(
        "INSERT INTO catalog_products (id, name, category, unit, priceMinor, image) VALUES (?, ?, ?, ?, ?, ?)",
      );
      for (const {
        id,
        name,
        category,
        unit,
        priceMinor,
        image,
        stock,
      } of seeds) {
        seedCategory.run(category);
        seedStock.run(id, stock);
        seedProduct.run(id, name, category, unit, priceMinor, image);
      }
      db.exec("PRAGMA user_version = 1");
    });
  }

  const select = `
    SELECT p.id, p.name, c.name AS category, p.unit, p.priceMinor, p.image,
           p.active, p.revision, s.quantity AS stock
    FROM catalog_products p
    JOIN catalog_categories c ON c.name = p.category COLLATE NOCASE
    JOIN stock s ON s.id = p.id
  `;
  const list = db.prepare(
    `${select} WHERE (? OR p.active = 1) ORDER BY p.rowid`,
  );
  const byId = db.prepare(`${select} WHERE p.id = ?`);
  const categoryByName = db.prepare(
    "SELECT name FROM catalog_categories WHERE name = ?",
  );
  const insertCategory = db.prepare(
    "INSERT INTO catalog_categories VALUES (?)",
  );
  const listCategories = db.prepare(
    "SELECT name FROM catalog_categories ORDER BY name",
  );
  const addStock = db.prepare("INSERT INTO stock VALUES (?, ?)");
  const stockExists = db.prepare("SELECT 1 FROM stock WHERE id = ?");
  const addProduct = db.prepare(
    "INSERT INTO catalog_products (id, name, category, unit, priceMinor, image) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const writeProduct = db.prepare(`
    UPDATE catalog_products SET name = ?, category = ?, unit = ?, priceMinor = ?,
      image = ?, active = ?, revision = revision + 1 WHERE id = ?
  `);
  const addPhoto = db.prepare(
    "INSERT OR IGNORE INTO catalog_photos VALUES (?, ?)",
  );
  const readPhoto = db.prepare("SELECT bytes FROM catalog_photos WHERE id = ?");
  const cleanPhoto = db.prepare(`
    DELETE FROM catalog_photos WHERE id = ?
      AND NOT EXISTS (SELECT 1 FROM catalog_products WHERE image = ?)
  `);

  function addCategory(body) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!validText(name, 52) || name.toLowerCase() === "all")
      throw new RequestError(
        400,
        "Enter a category name other than All (up to 52 characters).",
      );
    return transaction(() => {
      if (categoryByName.get(name))
        throw new RequestError(409, "That category already exists.");
      insertCategory.run(name);
      return { name };
    });
  }

  function savePhoto(body, current) {
    if (body.photo === undefined) return current?.image || fallbackPhoto;
    if (body.photo === null) return fallbackPhoto;
    if (
      typeof body.photo !== "string" ||
      body.photo.length > 700000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(body.photo)
    ) {
      throw new RequestError(400, "Choose a JPEG photo up to 512 KB.");
    }
    const bytes = Buffer.from(body.photo, "base64");
    if (
      bytes.length < 4 ||
      bytes.length > 512 * 1024 ||
      bytes[0] !== 0xff ||
      bytes[1] !== 0xd8 ||
      bytes.at(-2) !== 0xff ||
      bytes.at(-1) !== 0xd9
    ) {
      throw new RequestError(400, "Choose a JPEG photo up to 512 KB.");
    }
    const hash = createHash("sha256").update(bytes).digest("hex");
    addPhoto.run(hash, bytes);
    return `/catalog-photos/${hash}.jpg`;
  }

  function save(id, body, create) {
    return transaction(() => {
      const current = byId.get(id);
      if (create) {
        if (stockExists.get(id))
          throw new RequestError(409, "This listing ID already exists.");
        if (!validStock(body.stock))
          throw new RequestError(
            400,
            "Enter a whole opening quantity from 0 to 1,000,000.",
          );
      } else {
        if (!current) throw new RequestError(404, "Listing not found.");
        if (body.revision !== current.revision)
          throw new RequestError(
            409,
            "The listing changed. Refresh and try again.",
          );
      }
      const { name, category, unit, priceMinor, active } = {
        ...current,
        ...body,
      };
      if (
        !validText(name, 120) ||
        !validText(category, 52) ||
        !validText(unit, 80) ||
        !Number.isInteger(priceMinor) ||
        priceMinor < 1 ||
        priceMinor > 10000000 ||
        (!create && active !== 1 && active !== 0)
      ) {
        throw new RequestError(
          400,
          "Enter a name, category, unit and valid price.",
        );
      }
      const existingCategory = categoryByName.get(category.trim());
      if (!existingCategory)
        throw new RequestError(400, "Choose an existing category.");
      const image = savePhoto(body, current);
      const fields = [
        name.trim(),
        existingCategory.name,
        unit.trim(),
        priceMinor,
        image,
      ];
      if (create) {
        addStock.run(id, body.stock);
        addProduct.run(id, ...fields);
      } else {
        writeProduct.run(...fields, active, id);
        const oldPhoto = current.image.match(uploadedPhoto);
        if (oldPhoto && current.image !== image)
          cleanPhoto.run(oldPhoto[1], current.image);
      }
      return byId.get(id);
    });
  }

  return {
    addCategory,
    save,
    list: (includeArchived = false) => list.all(Number(includeArchived)),
    categories: () => listCategories.all().map(({ name }) => name),
    get: (id) => byId.get(id),
    photo: (path) => {
      const match = path.match(uploadedPhoto);
      return match && readPhoto.get(match[1])?.bytes;
    },
  };
}

module.exports = { createStaffCatalog };
