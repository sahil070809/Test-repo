"use strict";

const login = document.querySelector("#staff-login");
const dashboard = document.querySelector("#staff-dashboard");
const statusText = document.querySelector("#staff-status");
const ordersList = document.querySelector("#staff-orders");
const stockList = document.querySelector("#staff-stock");
const previous = document.querySelector("#previous-page");
const next = document.querySelector("#next-page");
let staffKey = "";
let offset = 0;

function staffRequest(path, method = "GET", body) {
  return storeRequest(`/api/staff/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${staffKey}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function refresh() {
  const [page, inventory] = await Promise.all([
    staffRequest(`orders?offset=${offset}`),
    staffRequest("catalog"),
  ]);
  ordersList.innerHTML =
    page.orders
      .map(
        (order) => `
    <article class="staff-order" data-order="${order.id}">
      <h3>${escapeHtml(order.name)} · ${escapeHtml(order.status)}</h3>
      <p class="order-number">${order.id}</p>
      <p>${escapeHtml(order.phone)} · ${new Date(order.createdAt).toLocaleString()}</p>
      <ul>${order.items.map((item) => `<li>${item.quantity} × ${escapeHtml(item.name)}</li>`).join("")}</ul>
      <p><strong>${formatMoney(order.total, order.currency)}</strong> due at pickup · ${escapeHtml(order.pickup)}</p>
      <div class="staff-actions">${order.next
        .map(
          (value) =>
            `<button type="button" class="filter" data-status="${value}">${{ Ready: "Mark ready", Completed: "Complete order", Cancelled: "Cancel order" }[value]}</button>`,
        )
        .join("")}</div>
    </article>`,
      )
      .join("") || "<p>No pickup orders on this page.</p>";
  previous.disabled = offset === 0;
  next.disabled = !page.hasMore;
  stockList.innerHTML = inventory.products
    .map(
      (item) => `
    <form class="stock-form" data-id="${item.id}" data-stock="${item.stock}">
      <label>${escapeHtml(item.name)} <input type="number" name="quantity" min="0" max="1000000" step="1" value="${item.stock}" required></label>
      <button type="submit" class="filter">Save stock</button>
    </form>`,
    )
    .join("");
}

function signOut() {
  staffKey = "";
  offset = 0;
  dashboard.hidden = true;
  ordersList.replaceChildren();
  stockList.replaceChildren();
  login.hidden = false;
  login.reset();
  login.elements.key.focus();
}

async function run(button, operation, success = "") {
  if (dashboard.inert || login.inert) return;
  dashboard.inert = true;
  login.inert = true;
  statusText.textContent = "";
  try {
    await operation();
    statusText.textContent = success;
  } catch (error) {
    if (error.status === 401) signOut();
    statusText.textContent = error.status
      ? error.message
      : "Could not reach the store. Try again.";
  } finally {
    dashboard.inert = false;
    login.inert = false;
    if (!login.hidden) login.elements.key.focus();
    else if (
      button.isConnected &&
      !button.disabled &&
      button.getClientRects().length
    )
      button.focus();
    else document.querySelector("#staff-refresh").focus();
  }
}

login.addEventListener("submit", (event) => {
  event.preventDefault();
  run(event.submitter, async () => {
    staffKey = login.elements.key.value.trim();
    await refresh();
    login.reset();
    login.hidden = true;
    dashboard.hidden = false;
  });
});
document.querySelector("#staff-signout").addEventListener("click", () => {
  signOut();
  statusText.textContent = "Signed out.";
});
document
  .querySelector("#staff-refresh")
  .addEventListener("click", (event) =>
    run(event.currentTarget, refresh, "Dashboard updated."),
  );

async function changePage(button, step) {
  await run(button, async () => {
    offset += step;
    try {
      await refresh();
    } catch (error) {
      if (staffKey) offset -= step;
      throw error;
    }
  });
}
previous.addEventListener("click", () => changePage(previous, -50));
next.addEventListener("click", () => changePage(next, 50));

ordersList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-status]");
  if (!button) return;
  const status = button.dataset.status;
  if (
    status === "Cancelled" &&
    !window.confirm(
      "Cancel this order and return its items to available stock?",
    )
  )
    return;
  run(
    button,
    async () => {
      await staffRequest(
        `orders/${button.closest("[data-order]").dataset.order}`,
        "PATCH",
        { status },
      );
      await refresh();
    },
    "Order updated.",
  );
});

stockList.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target;
  run(
    event.submitter,
    async () => {
      await staffRequest(`stock/${form.dataset.id}`, "PATCH", {
        quantity: form.elements.quantity.valueAsNumber,
        expected: Number(form.dataset.stock),
      });
      await refresh();
    },
    "Stock updated.",
  );
});
