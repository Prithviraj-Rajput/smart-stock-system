const banner = document.getElementById("billing-banner");
const refreshButton = document.getElementById("billing-refresh-button");
const addButton = document.getElementById("billing-add-button");
const checkoutButton = document.getElementById("checkout-button");
const itemSelect = document.getElementById("billing-item-select");
const quantityInput = document.getElementById("billing-quantity-input");
const addToCartForm = document.getElementById("add-to-cart-form");
const cartBody = document.getElementById("cart-body");
const cartLineCount = document.getElementById("cart-line-count");
const cartTotalQuantity = document.getElementById("cart-total-quantity");
const lastSync = document.getElementById("billing-last-sync");

const IS_FILE_MODE = window.location.protocol === "file:";
const API_BASE = IS_FILE_MODE ? "http://127.0.0.1:5000" : "";

const state = {
    inventory: [],
    cart: [],
};

function getApiUrl(path) {
    return `${API_BASE}${path}`;
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => (
        {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
        }[character]
    ));
}

function setButtonBusy(button, isBusy, busyLabel) {
    if (!button.dataset.defaultLabel) {
        button.dataset.defaultLabel = button.textContent.trim();
    }

    button.disabled = isBusy;
    button.textContent = isBusy ? busyLabel : button.dataset.defaultLabel;
}

function showBanner(message, type = "success") {
    banner.textContent = message;
    banner.className = `runtime-banner ${type}`;

    window.clearTimeout(showBanner.timeoutId);
    showBanner.timeoutId = window.setTimeout(() => {
        banner.className = "runtime-banner hidden";
    }, 3500);
}

async function readJsonResponse(response) {
    const rawText = await response.text();
    let parsedBody = null;

    if (rawText) {
        try {
            parsedBody = JSON.parse(rawText);
        } catch (error) {
            parsedBody = null;
        }
    }

    if (!response.ok) {
        const errorMessage = parsedBody?.error || `Request failed with status ${response.status}.`;
        throw new Error(errorMessage);
    }

    return parsedBody;
}

function getInventoryItem(itemId) {
    return state.inventory.find((item) => item.id === itemId) || null;
}

function getCartEntry(itemId) {
    return state.cart.find((entry) => entry.item_id === itemId) || null;
}

function populateItemSelect() {
    const availableItems = state.inventory.filter((item) => item.current_stock > 0);

    if (!availableItems.length) {
        itemSelect.innerHTML = `<option value="">No in-stock items available</option>`;
        itemSelect.disabled = true;
        addButton.disabled = true;
        quantityInput.disabled = true;
        return;
    }

    itemSelect.innerHTML = availableItems
        .map((item) => (
            `<option value="${item.id}">${escapeHtml(item.item_name)} (${item.current_stock} in stock)</option>`
        ))
        .join("");

    itemSelect.disabled = false;
    addButton.disabled = false;
    quantityInput.disabled = false;
}

function renderCart() {
    if (!state.cart.length) {
        cartBody.innerHTML = `
            <tr>
                <td colspan="5" class="empty-state">Your cart is empty.</td>
            </tr>
        `;
        cartLineCount.textContent = "0";
        cartTotalQuantity.textContent = "0";
        checkoutButton.disabled = true;
        return;
    }

    let totalQuantity = 0;
    let hasInvalidLine = false;

    cartBody.innerHTML = state.cart
        .map((entry) => {
            const inventoryItem = getInventoryItem(entry.item_id);
            const currentStock = inventoryItem ? inventoryItem.current_stock : 0;
            const remaining = currentStock - entry.quantity;
            const isInvalid = !inventoryItem || remaining < 0;

            if (isInvalid) {
                hasInvalidLine = true;
            }

            totalQuantity += entry.quantity;

            return `
                <tr class="${isInvalid ? "row-alert" : ""}">
                    <td>${escapeHtml(entry.item_name)}</td>
                    <td>${currentStock}</td>
                    <td>${entry.quantity}</td>
                    <td>${remaining >= 0 ? remaining : "Not enough stock"}</td>
                    <td>
                        <button class="danger-btn cart-remove-btn" type="button" data-item-id="${entry.item_id}">
                            Remove
                        </button>
                    </td>
                </tr>
            `;
        })
        .join("");

    cartLineCount.textContent = String(state.cart.length);
    cartTotalQuantity.textContent = String(totalQuantity);
    checkoutButton.disabled = hasInvalidLine || !state.cart.length;
}

function addToCart(itemId, quantity) {
    const inventoryItem = getInventoryItem(itemId);
    if (!inventoryItem) {
        throw new Error("Selected item is no longer available.");
    }

    if (quantity <= 0) {
        throw new Error("Quantity must be greater than zero.");
    }

    const existingEntry = getCartEntry(itemId);
    const existingQuantity = existingEntry ? existingEntry.quantity : 0;

    if (existingQuantity + quantity > inventoryItem.current_stock) {
        throw new Error(`Only ${inventoryItem.current_stock} units are available for ${inventoryItem.item_name}.`);
    }

    if (existingEntry) {
        existingEntry.quantity += quantity;
    } else {
        state.cart.push({
            item_id: inventoryItem.id,
            item_name: inventoryItem.item_name,
            quantity,
        });
    }
}

async function loadInventory() {
    const response = await fetch(getApiUrl("/api/inventory"));
    const data = await readJsonResponse(response);
    state.inventory = Array.isArray(data) ? data : [];
    state.inventory.sort((left, right) => left.item_name.localeCompare(right.item_name));

    populateItemSelect();
    renderCart();
    lastSync.textContent = `Last synced ${new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
    }).format(new Date())}`;
}

async function handleRefresh() {
    setButtonBusy(refreshButton, true, "Refreshing...");

    try {
        await loadInventory();
        showBanner("Inventory refreshed for billing.", "success");
    } catch (error) {
        showBanner(error.message, "warning");
    } finally {
        setButtonBusy(refreshButton, false, "Refreshing...");
    }
}

function handleAddToCart(event) {
    event.preventDefault();

    if (!addToCartForm.reportValidity()) {
        return;
    }

    const itemId = Number(itemSelect.value);
    const quantity = Number(quantityInput.value);

    try {
        addToCart(itemId, quantity);
        renderCart();
        quantityInput.value = "1";
        showBanner("Item added to cart.", "success");
    } catch (error) {
        showBanner(error.message, "warning");
    }
}

function handleCartClick(event) {
    const removeButton = event.target.closest(".cart-remove-btn");
    if (!removeButton) {
        return;
    }

    const itemId = Number(removeButton.dataset.itemId);
    state.cart = state.cart.filter((entry) => entry.item_id !== itemId);
    renderCart();
    showBanner("Item removed from cart.", "success");
}

async function handleCheckout() {
    if (!state.cart.length) {
        return;
    }

    setButtonBusy(checkoutButton, true, "Processing...");

    try {
        const response = await fetch(getApiUrl("/api/checkout"), {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                cart: state.cart.map((entry) => ({
                    item_id: entry.item_id,
                    quantity: entry.quantity,
                })),
            }),
        });
        const data = await readJsonResponse(response);

        state.cart = [];
        await loadInventory();

        const alertCount = Array.isArray(data.low_stock_alerts) ? data.low_stock_alerts.length : 0;
        if (alertCount > 0) {
            showBanner(
                `Checkout complete (${data.purchased_units} units). ${alertCount} low-stock alert ${alertCount === 1 ? "was" : "were"} triggered.`,
                "warning"
            );
            return;
        }

        showBanner(`Checkout complete (${data.purchased_units} units).`, "success");
    } catch (error) {
        showBanner(error.message, "warning");
    } finally {
        setButtonBusy(checkoutButton, false, "Processing...");
    }
}

async function bootBilling() {
    try {
        await loadInventory();
    } catch (error) {
        showBanner(error.message, "warning");
    }
}

refreshButton.addEventListener("click", handleRefresh);
addToCartForm.addEventListener("submit", handleAddToCart);
cartBody.addEventListener("click", handleCartClick);
checkoutButton.addEventListener("click", handleCheckout);

bootBilling();
