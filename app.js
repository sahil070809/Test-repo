const products = [
  {
    id: "apples",
    name: "Crisp red apples",
    category: "Produce",
    unit: "1 kg",
    price: 4.5,
    image: "assets/apples.jpg",
    tag: "A favorite",
  },
  {
    id: "bananas",
    name: "Everyday bananas",
    category: "Produce",
    unit: "1 bunch",
    price: 2.95,
    image: "assets/bananas.jpg",
    tag: "Fresh pick",
  },
  {
    id: "bread",
    name: "Rustic wholegrain loaf",
    category: "Bakery",
    unit: "1 loaf",
    price: 5.5,
    image: "assets/bread.jpg",
    tag: "Daily staple",
  },
  {
    id: "milk",
    name: "Whole milk",
    category: "Dairy",
    unit: "1 litre",
    price: 3.25,
    image: "assets/milk.jpg",
    tag: "Everyday",
  },
  {
    id: "eggs",
    name: "A dozen eggs",
    category: "Dairy",
    unit: "12 eggs",
    price: 4.75,
    image: "assets/eggs2.jpg",
    tag: "Kitchen staple",
  },
  {
    id: "rice",
    name: "Long grain rice",
    category: "Pantry",
    unit: "1 kg",
    price: 4.25,
    image: "assets/rice.jpg",
    tag: "Pantry pick",
  },
  {
    id: "coffee",
    name: "Coffee beans",
    category: "Pantry",
    unit: "250 g",
    price: 9.0,
    image: "assets/coffee.jpg",
    tag: "Morning ritual",
  },
  {
    id: "soap",
    name: "Restorative hair mask",
    category: "Personal care",
    unit: "1 tube",
    price: 4.0,
    image: "assets/soap.jpg",
    tag: "Personal care",
  },
];

const grid = document.querySelector("#product-grid");
const search = document.querySelector("#product-search");
const emptyResults = document.querySelector("#empty-results");
const dialog = document.querySelector("#cart-dialog");
const cartItems = document.querySelector("#cart-items");
const cartTotal = document.querySelector("#cart-total");
const liveAnnouncement = document.querySelector("#announcement");
let activeCategory = "All";
let cart = {};
try {
  const savedCart = JSON.parse(localStorage.getItem("goodday-cart") || "{}");
  if (savedCart && typeof savedCart === "object" && !Array.isArray(savedCart)) {
    for (const product of products) {
      const quantity = savedCart[product.id];
      if (Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 999)
        cart[product.id] = quantity;
    }
  }
} catch {
  /* The basket still works for this session if storage is unavailable. */
}
const money = (amount) => `$${amount.toFixed(2)}`;

function renderProducts() {
  const query = search.value.trim().toLowerCase();
  const matching = products.filter(
    (product) =>
      (activeCategory === "All" || product.category === activeCategory) &&
      `${product.name} ${product.category}`.toLowerCase().includes(query),
  );
  grid.innerHTML = matching
    .map(
      (product) => `
    <article class="product-card">
      <div class="product-image"><img src="${product.image}" alt="${product.name}"><span class="product-tag">${product.tag}</span><button class="add-button" type="button" data-add="${product.id}" aria-label="Add ${product.name} to basket">+</button></div>
      <div class="product-meta"><div><span class="product-category">${product.category}</span><h3>${product.name}</h3><span class="product-unit">${product.unit}</span></div><span class="price">${money(product.price)}</span></div>
    </article>`,
    )
    .join("");
  emptyResults.hidden = matching.length > 0;
}
function setCategory(category) {
  activeCategory = category;
  document.querySelectorAll("[data-filter]").forEach((button) => {
    const active = button.dataset.filter === category;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  renderProducts();
}
function saveAndRenderCart() {
  try {
    localStorage.setItem("goodday-cart", JSON.stringify(cart));
  } catch {
    /* Ignore unavailable storage. */
  }
  const selected = products.filter((product) => cart[product.id]);
  const count = selected.reduce((sum, product) => sum + cart[product.id], 0);
  document.querySelectorAll("[data-cart-count]").forEach((element) => {
    element.textContent = count;
  });
  cartTotal.textContent = money(
    selected.reduce(
      (sum, product) => sum + product.price * cart[product.id],
      0,
    ),
  );
  cartItems.innerHTML = selected.length
    ? selected
        .map(
          (product) => `
    <div class="cart-item"><img src="${product.image}" alt=""><div><h3>${product.name}</h3><p>${product.unit} · ${money(product.price)}</p><div class="quantity"><button type="button" data-change="${product.id}" data-delta="-1" aria-label="Remove one ${product.name}">−</button><span>${cart[product.id]}</span><button type="button" data-change="${product.id}" data-delta="1" aria-label="Add one ${product.name}">+</button></div></div><strong>${money(product.price * cart[product.id])}</strong></div>`,
        )
        .join("")
    : '<p class="cart-empty">Your basket is empty. Let’s find you something good.</p>';
}

document
  .querySelectorAll("[data-filter]")
  .forEach((button) =>
    button.addEventListener("click", () => setCategory(button.dataset.filter)),
  );
document.querySelectorAll("[data-category-link]").forEach((button) =>
  button.addEventListener("click", () => {
    search.value = "";
    setCategory(button.dataset.categoryLink);
    document.querySelector("#products").scrollIntoView({ behavior: "smooth" });
  }),
);
search.addEventListener("input", renderProducts);
document.querySelector(".search-toggle").addEventListener("click", () => {
  document.querySelector("#products").scrollIntoView({ behavior: "smooth" });
  search.focus({ preventScroll: true });
});
grid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-add]");
  if (!button) return;
  const product = products.find((item) => item.id === button.dataset.add);
  cart[product.id] = Math.min((cart[product.id] || 0) + 1, 999);
  saveAndRenderCart();
  liveAnnouncement.textContent = `${product.name} added to your basket.`;
});
cartItems.addEventListener("click", (event) => {
  const button = event.target.closest("[data-change]");
  if (!button) return;
  const id = button.dataset.change;
  cart[id] = Math.min((cart[id] || 0) + Number(button.dataset.delta), 999);
  if (cart[id] <= 0) delete cart[id];
  saveAndRenderCart();
});
document
  .querySelector("[data-open-cart]")
  .addEventListener("click", () => dialog.showModal());
document
  .querySelector(".close-cart")
  .addEventListener("click", () => dialog.close());
document
  .querySelector(".continue-shopping")
  .addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});
document.querySelector("#year").textContent = new Date().getFullYear();
renderProducts();
saveAndRenderCart();
