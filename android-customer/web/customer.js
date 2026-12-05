"use strict";

(() => {
  const demo = location.hostname === "goodday-app.invalid";
  const historyKey = "goodday-order-history";
  const demoKey = "goodday-local-demo";
  const states = {
    Pending: "Waiting for the store to prepare your order.",
    Ready: "Your order is ready for pickup.",
    Completed: "This order has been picked up.",
    Cancelled: "The store cancelled this order.",
  };

  function readLocal(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) || fallback;
    } catch {
      return fallback;
    }
  }

  function saveReceipt(receipt, submission, products) {
    const saved = readLocal(historyKey, []);
    const previous = saved.find((item) => item.id === receipt.id);
    const items = submission.items.map(({ id, quantity }) => {
      const product = products.find((entry) => entry.id === id);
      return { quantity, name: product ? product.name : id };
    });
    const next = {
      ...receipt,
      requestId: submission.requestId,
      placedAt: previous ? previous.placedAt : new Date().toISOString(),
      items: previous ? previous.items : items,
    };
    try {
      const orders = saved.filter((item) => item.id !== receipt.id);
      orders.unshift(next);
      localStorage.setItem(historyKey, JSON.stringify(orders));
      return true;
    } catch {
      return false;
    }
  }

  let demoCatalog;
  function demoError(status, message) {
    const error = new Error(message);
    error.status = status;
    throw error;
  }

  async function demoRequest(path, options) {
    if (!demoCatalog) {
      const response = await fetch("/catalog.demo.json");
      if (!response.ok) throw new Error("Demo catalog unavailable.");
      demoCatalog = await response.json();
    }
    const state = readLocal(demoKey, { stock: {}, receipts: {} });
    if (path === "/api/store") {
      return {
        ...demoCatalog,
        products: demoCatalog.products.map((product) => ({
          ...product,
          stock:
            state.stock[product.id] === undefined
              ? product.stock
              : state.stock[product.id],
        })),
      };
    }

    if (path === "/api/orders" && options.method === "POST") {
      const { name, phone, requestId, items } = JSON.parse(options.body);
      const digits = phone.replace(/\D/g, "");
      if (
        !name.trim() ||
        !/^\+?[0-9 ().-]+$/.test(phone.trim()) ||
        digits.length < 7 ||
        digits.length > 15
      ) {
        demoError(400, "Enter a sample contact name and valid phone number.");
      }
      if (state.receipts[requestId]) return state.receipts[requestId];
      let total = 0;
      for (const item of items) {
        const product = demoCatalog.products.find(
          (entry) => entry.id === item.id,
        );
        const available =
          state.stock[item.id] === undefined
            ? product && product.stock
            : state.stock[item.id];
        if (
          !product ||
          available < item.quantity ||
          product.priceMinor !== item.priceMinor
        ) {
          demoError(
            409,
            "One of the demo products changed. Review your basket.",
          );
        }
        state.stock[item.id] = available - item.quantity;
        total += item.quantity * item.priceMinor;
      }
      const receipt = {
        id: newRequestId(),
        total,
        pickup: demoCatalog.pickup,
        currency: demoCatalog.currency,
        status: "Pending",
      };
      state.receipts[requestId] = receipt;
      localStorage.setItem(demoKey, JSON.stringify(state));
      return receipt;
    }

    const statusPath = path.match(/^\/api\/orders\/([^/]+)\/status$/);
    if (statusPath) {
      const key = options.headers.Authorization.slice(7);
      const receipt = state.receipts[key];
      if (receipt && receipt.id === statusPath[1]) return receipt;
    }
    demoError(404, "Order not found.");
  }

  window.gooddayCustomer = { demo, demoRequest, saveReceipt };

  const nav = document.createElement("nav");
  nav.className = "customer-nav";
  nav.setAttribute("aria-label", "Shop navigation");
  nav.innerHTML = `
    <button type="button" data-shop>Shop</button>
    <button type="button" data-orders>My orders</button>
    <button type="button" data-basket>Basket</button>`;
  document.body.append(nav);

  const ordersDialog = document.createElement("dialog");
  ordersDialog.className = "cart-dialog customer-orders";
  ordersDialog.setAttribute("aria-labelledby", "customer-orders-title");
  ordersDialog.innerHTML = `
    <div class="cart-head">
      <h2 id="customer-orders-title">My orders<span class="heading-dot">.</span></h2>
      <button type="button" class="close-cart" aria-label="Close orders">×</button>
    </div>
    <div class="customer-orders-body">
      <p class="customer-order-note"></p>
      <button class="filter" type="button" data-refresh-orders>Refresh statuses</button>
      <p class="customer-order-status" role="status"></p>
      <div class="customer-order-list"></div>
    </div>`;
  document.body.append(ordersDialog);

  const notice = document.createElement("div");
  notice.className = "customer-catalog-tools";
  const intro = document.createElement("p");
  intro.textContent = demo
    ? "Demo shopping · Orders stay on this device."
    : "Reserve online · Pay in store at pickup.";
  notice.append(intro);
  const refreshProducts = document.createElement("button");
  refreshProducts.className = "filter";
  refreshProducts.type = "button";
  refreshProducts.textContent = "Refresh products";
  notice.append(refreshProducts);
  document.querySelector("#catalog-status").before(notice);

  refreshProducts.addEventListener("click", async () => {
    refreshProducts.disabled = true;
    try {
      await refreshCatalog();
    } finally {
      refreshProducts.disabled = false;
    }
  });

  const list = ordersDialog.querySelector(".customer-order-list");
  const status = ordersDialog.querySelector(".customer-order-status");
  const refresh = ordersDialog.querySelector("[data-refresh-orders]");
  ordersDialog.querySelector(".customer-order-note").textContent = demo
    ? "These are practice orders saved on this device."
    : "Pickup orders placed on this device for this store.";

  function addText(parent, tag, content, className) {
    const element = document.createElement(tag);
    element.textContent = content;
    if (className) element.className = className;
    parent.append(element);
    return element;
  }

  function renderOrders(orders) {
    list.textContent = "";
    if (!orders.length) {
      addText(list, "p", "Your pickup orders will appear here.");
      return;
    }
    for (const order of orders) {
      const card = document.createElement("article");
      card.className = "customer-order";
      const title = document.createElement("div");
      title.className = "customer-order-heading";
      addText(title, "h3", "Pickup order");
      addText(title, "span", order.status, "customer-order-state");
      card.append(title);
      addText(card, "p", order.id, "order-number");
      addText(card, "p", new Date(order.placedAt).toLocaleString());
      const lines = document.createElement("ul");
      for (const { quantity, name } of order.items) {
        addText(lines, "li", `${quantity} × ${name}`);
      }
      card.append(lines);
      const active = order.status === "Pending" || order.status === "Ready";
      const money = formatMoney(order.total, order.currency);
      addText(
        card,
        "p",
        active && !demo ? `${money} due at pickup` : `Order total ${money}`,
      );
      if (active && !demo) addText(card, "p", order.pickup);
      addText(
        card,
        "p",
        demo
          ? "Practice order saved on this device."
          : states[order.status] || "Refresh to check this order.",
      );
      list.append(card);
    }
  }

  async function refreshOrders() {
    if (refresh.disabled) return;
    const saved = readLocal(historyKey, []);
    renderOrders(saved);
    if (!saved.length) {
      status.textContent = "";
      return;
    }
    refresh.disabled = true;
    status.textContent = "Checking open orders…";
    let failures = 0;
    const updates = new Map();
    try {
      for (const order of saved.filter(
        (item) => item.status === "Pending" || item.status === "Ready",
      )) {
        try {
          const current = await storeRequest(`/api/orders/${order.id}/status`, {
            headers: { Authorization: `Bearer ${order.requestId}` },
          });
          updates.set(order.id, current.status);
        } catch {
          failures += 1;
        }
      }
      const latest = readLocal(historyKey, []).map((order) =>
        updates.has(order.id)
          ? { ...order, status: updates.get(order.id) }
          : order,
      );
      localStorage.setItem(historyKey, JSON.stringify(latest));
      renderOrders(latest);
      status.textContent = failures
        ? "Some statuses could not be refreshed. Showing the last known status."
        : demo
          ? "Demo orders do not go to the store."
          : "Order statuses are up to date.";
    } catch {
      status.textContent = "Couldn't save the latest statuses on this device.";
    } finally {
      refresh.disabled = false;
    }
  }

  nav.querySelector("[data-shop]").addEventListener("click", () => {
    document.querySelector("#products").scrollIntoView();
  });
  nav.querySelector("[data-basket]").addEventListener("click", () => {
    document.querySelector("[data-open-cart]").click();
  });
  nav.querySelector("[data-orders]").addEventListener("click", () => {
    ordersDialog.showModal();
    refreshOrders();
  });
  ordersDialog
    .querySelector(".close-cart")
    .addEventListener("click", () => ordersDialog.close());
  ordersDialog.addEventListener("click", (event) => {
    if (event.target === ordersDialog) ordersDialog.close();
  });
  refresh.addEventListener("click", refreshOrders);
})();
