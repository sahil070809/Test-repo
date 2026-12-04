"use strict";

const grid = document.querySelector("#product-grid");
const search = document.querySelector("#product-search");
const sort = document.querySelector("#product-sort");
const filters = document.querySelector(".filter-row");
const catalogStatus = document.querySelector("#catalog-status");
const emptyResults = document.querySelector("#empty-results");
const dialog = document.querySelector("#cart-dialog");
const cartItems = document.querySelector("#cart-items");
const cartTotal = document.querySelector("#cart-total");
const basket = document.querySelector("#basket-view");
const checkout = document.querySelector("#checkout-form");
const confirmOrder = document.querySelector("#order-confirmation");
const cartTitle = document.querySelector("#cart-title");
const checkoutButton = document.querySelector("#start-checkout");
const orderButton = document.querySelector("#place-order");
const basketMessage = document.querySelector("#basket-message");
const checkoutError = document.querySelector("#checkout-error");
const liveAnnouncement = document.querySelector("#announcement");

let store;
let activeCategory = "All";
let cart = Object.create(null);
const customerApp = window.gooddayCustomer;
const localDemo = customerApp && customerApp.demo;
const pendingKey = "goodday-pending-order";
const pendingStorage = customerApp ? localStorage : sessionStorage;
let submission;
let submitting = false;
const money = (amount) => formatMoney(amount, store.currency);

try {
  submission = JSON.parse(pendingStorage.getItem(pendingKey));
  const saved = JSON.parse(localStorage.getItem("goodday-cart") || "{}");
  for (const [id, quantity] of Object.entries(saved || {})) {
    if (Number.isInteger(quantity) && quantity > 0 && quantity <= 999)
      cart[id] = quantity;
  }
} catch {
  // The basket still works for this visit without storage.
}

function canAdd(product) {
  return !submission && (cart[product.id] || 0) < Math.min(product.stock, 999);
}

function clearSubmission() {
  pendingStorage.removeItem(pendingKey);
  submission = undefined;
}

async function loadStore() {
  store = await storeRequest("/api/store");
  const categories = [
    ...new Set(store.products.map(({ category }) => category)),
  ];
  if (!categories.includes(activeCategory)) activeCategory = "All";
  filters.textContent = "";
  filters.append(
    ...["All", ...categories].map((category) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "filter";
      button.dataset.filter = category;
      button.textContent = category === "All" ? "All products" : category;
      return button;
    }),
  );
  document.title = `${store.name} — Everyday essentials`;
  document.querySelectorAll("[data-store-name]").forEach((element) => {
    element.textContent = store.name;
  });
  document
    .querySelector(".header .brand")
    .setAttribute("aria-label", `${store.name} home`);
  document.querySelector("#pickup-details").textContent = localDemo
    ? "Practice checkout. No payment or pickup is scheduled."
    : `Pay at pickup. ${store.pickup}`;
  document.querySelector("#checkout-demo").hidden = !store.demo;
  const note = document.querySelector("#catalog-note");
  note.textContent = store.demo
    ? "Demo store. Products, prices, and orders are examples."
    : store.contact;
  note.hidden = !note.textContent;
  document.querySelectorAll("[data-category-link]").forEach((button) => {
    button.hidden = !categories.includes(button.dataset.categoryLink);
  });
  document.querySelector("#categories").hidden = !document.querySelector(
    "[data-category-link]:not([hidden])",
  );
  for (const id of Object.keys(cart)) {
    if (!store.products.some((product) => product.id === id)) delete cart[id];
  }
  setCategory(activeCategory);
  renderCart();
}

function renderProducts() {
  if (!store) return;
  const query = search.value.trim().toLowerCase();
  const matching = store.products.filter(
    (product) =>
      (activeCategory === "All" || product.category === activeCategory) &&
      `${product.name} ${product.category} ${product.unit}`
        .toLowerCase()
        .includes(query),
  );
  if (sort.value === "low")
    matching.sort((a, b) => a.priceMinor - b.priceMinor);
  if (sort.value === "high")
    matching.sort((a, b) => b.priceMinor - a.priceMinor);
  if (sort.value === "name")
    matching.sort((a, b) => a.name.localeCompare(b.name));
  grid.innerHTML = matching
    .map(
      (product) => `
    <article class="product-card">
      <div class="product-image">
        <img src="${escapeHtml(product.image)}" alt="" loading="lazy">
        ${product.stock === 0 ? '<span class="product-tag">Out of stock</span>' : ""}
        <button class="add-button" type="button" data-add="${escapeHtml(product.id)}" aria-label="Add ${escapeHtml(product.name)} to basket" ${canAdd(product) ? "" : "disabled"}>+</button>
      </div>
      <div class="product-meta"><div><span class="product-category">${escapeHtml(product.category)}</span>
      <h3>${escapeHtml(product.name)}</h3><span class="product-unit">${escapeHtml(product.unit)}</span></div>
      <span class="price">${money(product.priceMinor)}</span></div>
    </article>`,
    )
    .join("");
  catalogStatus.textContent = `${matching.length} ${matching.length === 1 ? "product" : "products"}`;
  emptyResults.hidden = matching.length > 0;
}

function setCategory(category) {
  activeCategory = category;
  for (const button of filters.children) {
    const active = button.dataset.filter === category;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }
  renderProducts();
}

function renderCart() {
  if (!store) return;
  try {
    localStorage.setItem("goodday-cart", JSON.stringify(cart));
  } catch {
    // No persistent storage is required during the visit.
  }
  const selected = store.products.filter((product) => cart[product.id]);
  const count = selected.reduce((sum, product) => sum + cart[product.id], 0);
  const total = money(
    selected.reduce(
      (sum, product) => sum + product.priceMinor * cart[product.id],
      0,
    ),
  );
  document.querySelector("[data-cart-count]").textContent = count;
  document
    .querySelector("[data-open-cart]")
    .setAttribute("aria-label", `Open basket (${count} items)`);
  cartTotal.textContent = total;
  document.querySelector("#checkout-total").textContent = submission
    ? formatMoney(
        submission.items.reduce(
          (sum, item) => sum + item.quantity * item.priceMinor,
          0,
        ),
        submission.currency,
      )
    : total;
  checkoutButton.disabled =
    !submission &&
    (!count ||
      selected.some((product) => cart[product.id] > product.stock) ||
      selected.length > 100);
  cartItems.innerHTML = selected.length
    ? selected
        .map(
          ({ id, name, image, unit, priceMinor, stock }) => `
    <div class="cart-item"><img src="${escapeHtml(image)}" alt=""><div><h3>${escapeHtml(name)}</h3>
      <p>${escapeHtml(unit)} · ${money(priceMinor)}</p>
      ${cart[id] > stock ? `<p class="stock-warning">Only ${stock} available. Reduce quantity to continue.</p>` : ""}
      <div class="quantity">
        <button type="button" data-change="${escapeHtml(id)}" data-delta="-1" aria-label="Remove one ${escapeHtml(name)}" ${submission ? "disabled" : ""}>−</button>
        <span>${cart[id]}</span>
        <button type="button" data-change="${escapeHtml(id)}" data-delta="1" aria-label="Add one ${escapeHtml(name)}" ${submission || cart[id] >= Math.min(stock, 999) ? "disabled" : ""}>+</button>
      </div>
    </div><strong>${money(priceMinor * cart[id])}</strong></div>`,
        )
        .join("")
    : '<p class="cart-empty">Your basket is empty.</p>';
  if (selected.length > 100) {
    cartItems.insertAdjacentHTML(
      "beforeend",
      "<p>A pickup order can contain up to 100 different products.</p>",
    );
  }
  for (const button of grid.querySelectorAll("[data-add]")) {
    const product = store.products.find(({ id }) => id === button.dataset.add);
    button.disabled = !canAdd(product);
  }
}

function showCartView(view, title) {
  for (const panel of [basket, checkout, confirmOrder])
    panel.hidden = panel !== view;
  cartTitle.textContent = title;
}

function setCheckoutError(message) {
  checkoutError.textContent = message;
  checkoutError.hidden = !message;
}

function setSubmitting(active) {
  submitting = active;
  for (const control of checkout.elements) control.disabled = active;
  dialog.querySelector(".close-cart").disabled = active;
  checkout.querySelector("#back-to-basket").disabled =
    active || Boolean(submission);
  if (active) orderButton.textContent = "Placing order…";
  else
    orderButton.textContent = submission
      ? "Retry pickup order"
      : "Place pickup order";
}

filters.addEventListener("click", (event) => {
  const button = event.target.closest("[data-filter]");
  if (button) setCategory(button.dataset.filter);
});
for (const button of document.querySelectorAll("[data-category-link]")) {
  button.addEventListener("click", () => {
    search.value = "";
    setCategory(button.dataset.categoryLink);
    document.querySelector("#products").scrollIntoView();
  });
}
search.addEventListener("input", renderProducts);
sort.addEventListener("change", renderProducts);
document.querySelector(".search-toggle").addEventListener("click", () => {
  document.querySelector("#products").scrollIntoView();
  search.focus({ preventScroll: true });
});

grid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-add]");
  if (!button || button.disabled || submission) return;
  const product = store.products.find(({ id }) => id === button.dataset.add);
  cart[product.id] = (cart[product.id] || 0) + 1;
  renderCart();
  liveAnnouncement.textContent = `${product.name} added to your basket.`;
});
cartItems.addEventListener("click", (event) => {
  const button = event.target.closest("[data-change]");
  if (!button || button.disabled || submission) return;
  const { change: id, delta } = button.dataset;
  cart[id] += Number(delta);
  if (cart[id] <= 0) delete cart[id];
  renderCart();
  const next =
    cartItems.querySelector(
      `[data-change="${CSS.escape(id)}"][data-delta="${delta}"]:not(:disabled)`,
    ) ||
    cartItems.querySelector(
      `[data-change="${CSS.escape(id)}"]:not(:disabled)`,
    ) ||
    cartItems.querySelector("button");
  (next || checkoutButton.nextElementSibling).focus();
});

document.querySelector("[data-open-cart]").addEventListener("click", () => {
  if (store && submission && checkout.hidden) openCheckout();
  dialog.showModal();
});
for (const button of dialog.querySelectorAll(
  ".close-cart, #basket-view .continue-shopping, #close-confirmation",
)) {
  button.addEventListener("click", () => dialog.close());
}
dialog.addEventListener("cancel", (event) => {
  if (submitting) event.preventDefault();
});
dialog.addEventListener("click", (event) => {
  if (event.target === dialog && !submitting) dialog.close();
});
dialog.addEventListener("close", () => {
  if (!submission && !confirmOrder.hidden) showCartView(basket, "Your basket");
});
function openCheckout() {
  basketMessage.hidden = true;
  setCheckoutError(
    submission
      ? "An order is awaiting confirmation. Use the original name and phone number to retry."
      : "",
  );
  setSubmitting(false);
  showCartView(checkout, "Pickup checkout");
  checkout.elements.name.focus();
}
checkoutButton.addEventListener("click", openCheckout);
document.querySelector("#back-to-basket").addEventListener("click", () => {
  showCartView(basket, "Your basket");
  checkoutButton.focus();
});

checkout.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submitting) return;
  const retry = Boolean(submission);
  if (!retry) {
    const pending = {
      requestId: newRequestId(),
      currency: store.currency,
      items: store.products
        .filter(({ id }) => cart[id])
        .map(({ id, priceMinor }) => ({ id, quantity: cart[id], priceMinor })),
    };
    try {
      pendingStorage.setItem(pendingKey, JSON.stringify(pending));
    } catch {
      setCheckoutError(
        "Enable browser storage before placing an order so you can safely retry if the connection drops.",
      );
      return;
    }
    submission = pending;
  }
  setCheckoutError("");
  setSubmitting(true);
  renderCart();
  try {
    const receipt = await storeRequest("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId: submission.requestId,
        items: submission.items,
        name: checkout.elements.name.value,
        phone: checkout.elements.phone.value,
      }),
    });
    const saved =
      !customerApp ||
      customerApp.saveReceipt(receipt, submission, store.products);
    cart = Object.create(null);
    renderCart();
    clearSubmission();
    checkout.reset();
    document.querySelector("#order-number").textContent = receipt.id;
    const receiptNotice = document.querySelector("#order-next");
    const pickupNote = localDemo
      ? "This practice order was saved on this device."
      : receipt.status === "Ready"
        ? "Your order is ready. Bring this order number to pickup."
        : "Save your order number for pickup. Wait for the store to confirm your order is ready.";
    receiptNotice.textContent = saved
      ? pickupNote
      : "This device couldn't save your order history. Keep this order number.";
    const cancelled = receipt.status === "Cancelled";
    const completed = receipt.status === "Completed";
    const pickupPending = !cancelled && !completed;
    receiptNotice.hidden = saved && !pickupPending;
    document.querySelector("#order-total").hidden = !pickupPending;
    document.querySelector("#order-pickup").hidden =
      localDemo || !pickupPending;
    document.querySelector("#order-total").textContent = localDemo
      ? `Practice total: ${formatMoney(receipt.total, receipt.currency)}.`
      : `${formatMoney(receipt.total, receipt.currency)} due at pickup.`;
    document.querySelector("#order-pickup").textContent = receipt.pickup;
    showCartView(
      confirmOrder,
      cancelled
        ? "Order cancelled"
        : completed
          ? "Order completed"
          : store.demo
            ? "Demo order received"
            : "Order received",
    );
    confirmOrder.focus();
    try {
      await loadStore();
    } catch {
      renderCart();
      catalogStatus.textContent = "Refresh the page to see current stock.";
    }
  } catch (error) {
    if (error.status >= 400 && error.status < 500) {
      if (error.status === 409 || (!retry && error.status === 400))
        clearSubmission();
      setCheckoutError(error.message);
      if (error.status === 409) {
        try {
          await loadStore();
        } catch {
          catalogStatus.textContent = "Refresh the page to see current stock.";
        }
        basketMessage.textContent = error.message;
        basketMessage.hidden = false;
        showCartView(basket, "Your basket");
        (
          cartItems.querySelector("button") || checkoutButton.nextElementSibling
        ).focus();
      }
    } else {
      setCheckoutError(
        "We couldn’t confirm your order. Retry to check this same submission.",
      );
    }
  } finally {
    setSubmitting(false);
    renderCart();
    if (!checkout.hidden) orderButton.focus();
  }
});

document.querySelector("#year").textContent = new Date().getFullYear();
async function refreshCatalog() {
  try {
    await loadStore();
    return true;
  } catch {
    catalogStatus.textContent =
      "The catalog is temporarily unavailable. Reload the page to try again.";
    return false;
  }
}

refreshCatalog();
