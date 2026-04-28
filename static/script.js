const inventoryBody = document.getElementById("inventory-body");
const addItemForm = document.getElementById("add-item-form");
const submitItemButton = document.getElementById("submit-item-button");
const refreshButton = document.getElementById("refresh-button");
const feedbackBanner = document.getElementById("feedback-banner");
const lastUpdated = document.getElementById("last-updated");
const searchInput = document.getElementById("search-input");
const filterButtons = document.querySelectorAll(".filter-chip");
const activityList = document.getElementById("activity-list");
const monitorStrip = document.getElementById("monitor-strip");
const monitorState = document.getElementById("monitor-state");
const totalItems = document.getElementById("total-items");
const lowStockItems = document.getElementById("low-stock-items");
const healthyItems = document.getElementById("healthy-items");
const restockGap = document.getElementById("restock-gap");
const runtimeBanner = document.getElementById("runtime-banner");
const connectionBadge = document.getElementById("connection-badge");
const connectionCopy = document.getElementById("connection-copy");
const emailBadge = document.getElementById("email-badge");
const seedDemoButton = document.getElementById("seed-demo-button");
const clearSearchButton = document.getElementById("clear-search-button");

const IS_FILE_MODE = window.location.protocol === "file:";
const API_BASE = IS_FILE_MODE ? "http://127.0.0.1:5000" : "";
const AUTO_REFRESH_MS = 30000;
const DEMO_ITEMS = [
    {
        item_name: "Wireless Mouse",
        current_stock: "24",
        threshold_limit: "8",
        manager_email: "ops@example.com",
    },
    {
        item_name: "USB-C Dock",
        current_stock: "5",
        threshold_limit: "6",
        manager_email: "warehouse@example.com",
    },
    {
        item_name: "Laptop Stand",
        current_stock: "18",
        threshold_limit: "7",
        manager_email: "support@example.com",
    },
];

const state = {
    inventory: [],
    filter: "all",
    query: "",
    activities: [],
    autoRefreshId: null,
    backendAvailable: false,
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

function pluralize(count, singular, plural = `${singular}s`) {
    return count === 1 ? singular : plural;
}

function showMessage(message, type = "success") {
    feedbackBanner.textContent = message;
    feedbackBanner.className = `feedback-banner ${type}`;

    window.clearTimeout(showMessage.timeoutId);
    showMessage.timeoutId = window.setTimeout(() => {
        feedbackBanner.className = "feedback-banner hidden";
    }, 3200);
}

function setRuntimeBanner(message, type = "warning") {
    if (!message) {
        runtimeBanner.className = "runtime-banner hidden";
        runtimeBanner.textContent = "";
        return;
    }

    runtimeBanner.textContent = message;
    runtimeBanner.className = `runtime-banner ${type}`;
}

function setConnectionStatus(isOnline, message) {
    state.backendAvailable = isOnline;
    connectionBadge.textContent = isOnline ? "Backend Online" : "Backend Offline";
    connectionBadge.className = `connection-badge ${isOnline ? "online" : "offline"}`;
    connectionCopy.textContent = message;

    if (IS_FILE_MODE) {
        setRuntimeBanner(
            isOnline
                ? "Folder mode detected. The page is talking to the local Flask server at http://127.0.0.1:5000."
                : "You opened the page from the folder. Start the backend with launch_inventory_dashboard.bat, then refresh this page.",
            isOnline ? "success" : "warning"
        );
    } else if (!isOnline) {
        setRuntimeBanner("The dashboard cannot reach the backend right now. Keep the Flask server running and try Refresh Data.", "warning");
    } else {
        setRuntimeBanner("");
    }
}

function setEmailStatus(emailMode, senderEmail = "") {
    if (!emailBadge) {
        return;
    }

    if (emailMode === "live") {
        emailBadge.textContent = senderEmail
            ? `Reminder emails are on (${senderEmail})`
            : "Reminder emails are on";
        emailBadge.className = "email-badge live";
        return;
    }

    emailBadge.textContent = "Reminder emails need setup";
    emailBadge.className = "email-badge preview";
}

function setButtonBusy(button, isBusy, busyLabel) {
    if (!button.dataset.defaultLabel) {
        button.dataset.defaultLabel = button.textContent.trim();
    }

    button.disabled = isBusy;
    button.textContent = isBusy ? busyLabel : button.dataset.defaultLabel;
}

function setFormAvailability(isEnabled) {
    Array.from(addItemForm.elements).forEach((element) => {
        if (element.id === "clear-search-button") {
            return;
        }

        element.disabled = !isEnabled;
    });

    seedDemoButton.disabled = !isEnabled;
}

function addActivity(message, tone = "neutral") {
    state.activities.unshift({
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        message,
        tone,
        createdAt: new Date(),
    });

    state.activities = state.activities.slice(0, 6);
    renderActivityList();
}

function renderActivityList() {
    if (!state.activities.length) {
        activityList.innerHTML = `
            <li class="activity-empty">No updates yet. Add a product to get started.</li>
        `;
        return;
    }

    activityList.innerHTML = state.activities
        .map((activity) => `
            <li class="activity-item ${activity.tone}">
                <span class="activity-dot" aria-hidden="true"></span>
                <div class="activity-body">
                    <strong>${escapeHtml(activity.message)}</strong>
                    <span>${new Intl.DateTimeFormat(undefined, {
                        hour: "numeric",
                        minute: "2-digit",
                    }).format(activity.createdAt)}</span>
                </div>
            </li>
        `)
        .join("");
}

function getVisibleInventory() {
    const normalizedQuery = state.query.trim().toLowerCase();

    return [...state.inventory]
        .filter((item) => {
            if (state.filter === "low") {
                return item.is_low_stock;
            }

            if (state.filter === "healthy") {
                return !item.is_low_stock;
            }

            return true;
        })
        .filter((item) => {
            if (!normalizedQuery) {
                return true;
            }

            return [item.item_name, item.manager_email]
                .some((value) => value.toLowerCase().includes(normalizedQuery));
        })
        .sort((left, right) => {
            if (left.is_low_stock !== right.is_low_stock) {
                return Number(right.is_low_stock) - Number(left.is_low_stock);
            }

            return left.item_name.localeCompare(right.item_name);
        });
}

function updateSummary() {
    const lowStockCount = state.inventory.filter((item) => item.is_low_stock).length;
    const healthyCount = state.inventory.length - lowStockCount;
    const restockUnits = state.inventory.reduce(
        (sum, item) => sum + Math.max(item.threshold_limit - item.current_stock, 0),
        0
    );

    totalItems.textContent = state.inventory.length;
    lowStockItems.textContent = lowStockCount;
    healthyItems.textContent = healthyCount;
    restockGap.textContent = restockUnits;

    if (!state.inventory.length) {
        monitorState.textContent = state.backendAvailable
            ? "No products added yet"
            : "Waiting for backend connection";
        monitorStrip.className = "monitor-strip";
        monitorStrip.innerHTML = `
            <strong>${state.backendAvailable ? "Ready for your first product" : "Connection needed first"}</strong>
            <span>${state.backendAvailable
                ? "Add a product to begin refill reminders and automatic email alerts."
                : "Start the app first so you can save products, load sample data, and send reminders."}</span>
        `;
        return;
    }

    if (lowStockCount) {
        monitorState.textContent = `${lowStockCount} ${pluralize(lowStockCount, "product")} needs a refill`;
        monitorStrip.className = "monitor-strip attention";
        monitorStrip.innerHTML = `
            <strong>Time to top up</strong>
            <span>${lowStockCount} ${pluralize(lowStockCount, "product")} ${lowStockCount === 1 ? "is" : "are"} at or below the refill point. Adding ${restockUnits} ${pluralize(restockUnits, "unit")} will bring everything back into a safer spot.</span>
        `;
        return;
    }

    monitorState.textContent = "Everything looks healthy";
    monitorStrip.className = "monitor-strip";
    monitorStrip.innerHTML = `
        <strong>You are in great shape</strong>
        <span>All tracked products are sitting above their refill point. The page refreshes itself every 30 seconds.</span>
    `;
}

function describeStockPosition(item) {
    const difference = item.current_stock - item.threshold_limit;

    if (difference < 0) {
        return `${Math.abs(difference)} below refill point`;
    }

    if (difference === 0) {
        return "At refill point";
    }

    return `${difference} above refill point`;
}

function calculateMeterWidth(item) {
    const rangeCeiling = Math.max(item.current_stock, item.threshold_limit * 2, 1);
    return Math.max(4, Math.min(100, (item.current_stock / rangeCeiling) * 100));
}

function renderInventoryTable() {
    const visibleInventory = getVisibleInventory();

    if (!visibleInventory.length) {
        let emptyMessage = "No products yet. Add your first one to start tracking it.";

        if (!state.backendAvailable) {
            emptyMessage = "The app is not reachable yet. Start the launcher, then refresh this page.";
        } else if (state.inventory.length) {
            emptyMessage = "No products match your search right now.";
        }

        inventoryBody.innerHTML = `
            <tr>
                <td colspan="6" class="empty-state">${emptyMessage}</td>
            </tr>
        `;
        return;
    }

    inventoryBody.innerHTML = visibleInventory
        .map((item) => `
            <tr class="${item.is_low_stock ? "row-alert" : ""}">
                <td>
                    <div class="item-cell">
                        <strong>${escapeHtml(item.item_name)}</strong>
                        <span>Product #${item.id}</span>
                    </div>
                </td>
                <td>
                    <div class="stock-health">
                        <strong>${item.current_stock} ${pluralize(item.current_stock, "unit")}</strong>
                        <span>${escapeHtml(describeStockPosition(item))}</span>
                        <div class="stock-meter" aria-hidden="true">
                            <span style="width: ${calculateMeterWidth(item)}%"></span>
                        </div>
                    </div>
                </td>
                <td>
                    <div class="threshold-cell">
                        <strong>${item.threshold_limit} ${pluralize(item.threshold_limit, "unit")}</strong>
                        <span>Send a reminder at or below this point</span>
                    </div>
                </td>
                <td>
                    <div class="manager-cell">
                        <a class="email-link" href="mailto:${escapeHtml(item.manager_email)}">${escapeHtml(item.manager_email)}</a>
                        <span>Product owner</span>
                    </div>
                </td>
                <td>
                    <span class="status-pill ${item.is_low_stock ? "status-low" : "status-ok"}">
                        ${item.is_low_stock ? "Needs Refill" : "Looking Good"}
                    </span>
                </td>
                <td>
                    <form class="stock-form" data-item-id="${item.id}">
                        <div class="stock-stepper">
                            <button class="step-btn" type="button" data-step="-1" aria-label="Decrease stock">-</button>
                            <input
                                class="stock-input"
                                type="number"
                                name="current_stock"
                                min="0"
                                step="1"
                                value="${item.current_stock}"
                                required
                            >
                            <button class="step-btn" type="button" data-step="1" aria-label="Increase stock">+</button>
                        </div>
                        <div class="action-stack">
                            <button class="table-btn" type="submit">Save</button>
                            <button
                                class="danger-btn delete-btn"
                                type="button"
                                data-item-id="${item.id}"
                                data-item-name="${escapeHtml(item.item_name)}"
                            >
                                Remove
                            </button>
                        </div>
                    </form>
                </td>
            </tr>
        `)
        .join("");
}

function updateTimestamp() {
    lastUpdated.textContent = `Last synced ${new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
    }).format(new Date())}`;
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

async function verifyBackendConnection() {
    try {
        const response = await fetch(getApiUrl("/api/health"));
        const data = await readJsonResponse(response);
        setConnectionStatus(Boolean(data?.status === "ok"), "Everything is connected and ready to save.");
        setEmailStatus(data?.email_alerts_mode, data?.email_sender);
        setFormAvailability(true);
        return true;
    } catch (error) {
        setConnectionStatus(false, "Start the app to save products and send reminders.");
        setEmailStatus("preview");
        setFormAvailability(false);
        return false;
    }
}

async function loadInventory(options = {}) {
    const { silent = false, recordActivity = false } = options;

    if (!silent && !state.inventory.length) {
        inventoryBody.innerHTML = `
            <tr>
                <td colspan="6" class="empty-state">Loading latest inventory...</td>
            </tr>
        `;
    }

    try {
        const response = await fetch(getApiUrl("/api/inventory"));
        const data = await readJsonResponse(response);
        state.inventory = Array.isArray(data) ? data : [];
        setConnectionStatus(true, "Everything is connected and your products are being watched.");
        setFormAvailability(true);
        renderInventoryTable();
        updateSummary();
        updateTimestamp();

        if (recordActivity) {
            addActivity("Product list refreshed.", "neutral");
        }
    } catch (error) {
        setConnectionStatus(false, "Start the app to save products and send reminders.");
        setEmailStatus("preview");
        setFormAvailability(false);
        state.inventory = [];
        renderInventoryTable();
        updateSummary();
        showMessage(error.message, "error");
    }
}

async function createInventoryItem(event) {
    event.preventDefault();

    if (!addItemForm.reportValidity()) {
        return;
    }

    const formData = new FormData(addItemForm);
    const payload = {
        item_name: formData.get("item_name")?.toString().trim(),
        current_stock: formData.get("current_stock")?.toString().trim(),
        threshold_limit: formData.get("threshold_limit")?.toString().trim(),
        manager_email: formData.get("manager_email")?.toString().trim(),
    };

    setButtonBusy(submitItemButton, true, "Adding...");

    try {
        const response = await fetch(getApiUrl("/api/inventory"), {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(payload),
        });

        const data = await readJsonResponse(response);
        addItemForm.reset();
        await loadInventory({ silent: true });
        showMessage(
            data.is_low_stock
                ? `${data.item_name} was added and already needs a refill reminder.`
                : `${data.item_name} was added successfully.`,
            data.is_low_stock ? "warning" : "success"
        );
        addActivity(
            data.is_low_stock
                ? `Added ${data.item_name}. It immediately moved into the refill watch list.`
                : `Added ${data.item_name} with ${data.current_stock} starting units.`,
            data.is_low_stock ? "alert" : "success"
        );
    } catch (error) {
        showMessage(error.message, "error");
        addActivity(`Add item failed: ${error.message}`, "alert");
    } finally {
        setButtonBusy(submitItemButton, false, "Adding...");
    }
}

async function seedDemoData() {
    setButtonBusy(seedDemoButton, true, "Loading Demo...");

    try {
        for (const item of DEMO_ITEMS) {
            const response = await fetch(getApiUrl("/api/inventory"), {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(item),
            });

            await readJsonResponse(response);
        }

        await loadInventory({ silent: true });
        showMessage("Sample products loaded.", "success");
        addActivity("Loaded sample products so you can explore the page quickly.", "success");
    } catch (error) {
        showMessage(error.message, "error");
        addActivity(`Demo data load failed: ${error.message}`, "alert");
    } finally {
        setButtonBusy(seedDemoButton, false, "Loading Demo...");
    }
}

function adjustStockFromStepper(event) {
    const stepButton = event.target.closest(".step-btn");
    if (!stepButton) {
        return;
    }

    const stockForm = stepButton.closest(".stock-form");
    const stockInput = stockForm?.querySelector(".stock-input");
    if (!stockInput) {
        return;
    }

    const currentValue = Number(stockInput.value || 0);
    const stepValue = Number(stepButton.dataset.step || 0);
    stockInput.value = String(Math.max(0, currentValue + stepValue));
    stockInput.focus();
    stockInput.select();
}

async function updateInventoryStock(event) {
    const stockForm = event.target.closest(".stock-form");
    if (!stockForm) {
        return;
    }

    event.preventDefault();

    if (!stockForm.reportValidity()) {
        return;
    }

    const itemId = stockForm.dataset.itemId;
    const submitButton = stockForm.querySelector(".table-btn");
    const formData = new FormData(stockForm);
    const payload = {
        current_stock: formData.get("current_stock")?.toString().trim(),
    };

    setButtonBusy(submitButton, true, "Saving...");

    try {
        const response = await fetch(getApiUrl(`/api/inventory/${itemId}/stock`), {
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(payload),
        });

        const data = await readJsonResponse(response);
        await loadInventory({ silent: true });
        showMessage(`Updated ${data.item_name} stock to ${data.current_stock}.`, "success");
        addActivity(
            data.is_low_stock
                ? `Updated ${data.item_name}. It still needs a refill.`
                : `Updated ${data.item_name} stock to ${data.current_stock}.`,
            data.is_low_stock ? "alert" : "success"
        );
    } catch (error) {
        showMessage(error.message, "error");
        addActivity(`Stock update failed: ${error.message}`, "alert");
    } finally {
        setButtonBusy(submitButton, false, "Saving...");
    }
}

async function deleteInventoryItem(itemId, itemName, button) {
    const confirmed = window.confirm(`Remove ${itemName} from your products list?`);
    if (!confirmed) {
        return;
    }

    setButtonBusy(button, true, "Removing...");

    try {
        const response = await fetch(getApiUrl(`/api/inventory/${itemId}`), {
            method: "DELETE",
        });

        const data = await readJsonResponse(response);
        await loadInventory({ silent: true });
        showMessage(`${data.deleted_item.item_name} was removed.`, "success");
        addActivity(`Removed ${data.deleted_item.item_name} from the product list.`, "neutral");
    } catch (error) {
        showMessage(error.message, "error");
        addActivity(`Could not remove ${itemName}: ${error.message}`, "alert");
    } finally {
        setButtonBusy(button, false, "Removing...");
    }
}

async function refreshInventory() {
    setButtonBusy(refreshButton, true, "Refreshing...");

    try {
        await verifyBackendConnection();
        await loadInventory({ silent: true, recordActivity: true });
        showMessage("Inventory refreshed.", "success");
    } finally {
        setButtonBusy(refreshButton, false, "Refreshing...");
    }
}

function applyFilterState(nextFilter) {
    state.filter = nextFilter;

    filterButtons.forEach((button) => {
        button.classList.toggle("active", button.dataset.filter === nextFilter);
    });

    renderInventoryTable();
}

function clearSearchAndFilters() {
    state.query = "";
    searchInput.value = "";
    applyFilterState("all");
    renderInventoryTable();
    addActivity("Cleared the search and brought all products back into view.", "neutral");
}

function initializeAutoRefresh() {
    window.clearInterval(state.autoRefreshId);
    state.autoRefreshId = window.setInterval(() => {
        loadInventory({ silent: true });
    }, AUTO_REFRESH_MS);
}

async function bootDashboard() {
    addActivity("Page ready. Waiting for the first sync.", "neutral");

    if (IS_FILE_MODE) {
        setRuntimeBanner("You opened the page directly from the folder. Start launch_inventory_dashboard.bat for the full colorful experience with saving and reminders.", "warning");
    }

    await verifyBackendConnection();
    await loadInventory();
    initializeAutoRefresh();
}

addItemForm.addEventListener("submit", createInventoryItem);
inventoryBody.addEventListener("click", async (event) => {
    const deleteButton = event.target.closest(".delete-btn");
    if (deleteButton) {
        await deleteInventoryItem(
            deleteButton.dataset.itemId,
            deleteButton.dataset.itemName,
            deleteButton
        );
        return;
    }

    adjustStockFromStepper(event);
});
inventoryBody.addEventListener("submit", updateInventoryStock);
refreshButton.addEventListener("click", refreshInventory);
seedDemoButton.addEventListener("click", seedDemoData);
clearSearchButton.addEventListener("click", clearSearchAndFilters);
searchInput.addEventListener("input", (event) => {
    state.query = event.target.value;
    renderInventoryTable();
});

filterButtons.forEach((button) => {
    button.addEventListener("click", () => {
        applyFilterState(button.dataset.filter);
    });
});

window.addEventListener("beforeunload", () => {
    window.clearInterval(state.autoRefreshId);
});

bootDashboard();
