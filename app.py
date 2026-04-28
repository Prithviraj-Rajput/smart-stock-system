from __future__ import annotations

import atexit
import os
import sqlite3
import smtplib
import ssl
import threading
from datetime import datetime
from email.message import EmailMessage
from pathlib import Path

from apscheduler.schedulers.background import BackgroundScheduler
from flask import Flask, jsonify, render_template, request


BASE_DIR = Path(__file__).resolve().parent
DATABASE_PATH = BASE_DIR / "inventory.db"

# Prefer environment variables for secrets. These placeholder defaults keep local setup explicit.
EMAIL_SENDER = (os.getenv("EMAIL_SENDER") or "your-email@gmail.com").strip()
EMAIL_PASSWORD = (os.getenv("EMAIL_PASSWORD") or "your-app-password").strip()
SMTP_HOST = (os.getenv("SMTP_HOST") or "smtp.gmail.com").strip() or "smtp.gmail.com"
try:
    SMTP_PORT = int(os.getenv("SMTP_PORT") or "587")
except ValueError:
    SMTP_PORT = 587

app = Flask(__name__)
db_lock = threading.Lock()
alert_lock = threading.Lock()
runtime_lock = threading.Lock()
runtime_ready = False
active_low_stock_alerts: set[int] = set()


def get_db_connection() -> sqlite3.Connection:
    connection = sqlite3.connect(DATABASE_PATH, check_same_thread=False)
    connection.row_factory = sqlite3.Row
    return connection


def init_db() -> None:
    with db_lock:
        connection = get_db_connection()
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS inventory (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                item_name TEXT NOT NULL,
                current_stock INTEGER NOT NULL CHECK(current_stock >= 0),
                threshold_limit INTEGER NOT NULL CHECK(threshold_limit >= 0),
                manager_email TEXT NOT NULL
            )
            """
        )
        connection.commit()
        connection.close()


def ensure_runtime_ready() -> None:
    global runtime_ready

    if runtime_ready:
        return

    with runtime_lock:
        if runtime_ready:
            return

        init_db()
        if not scheduler.running:
            scheduler.start()
        runtime_ready = True


def serialize_item(row: sqlite3.Row) -> dict:
    stock_delta = row["current_stock"] - row["threshold_limit"]

    return {
        "id": row["id"],
        "item_name": row["item_name"],
        "current_stock": row["current_stock"],
        "threshold_limit": row["threshold_limit"],
        "manager_email": row["manager_email"],
        "is_low_stock": row["current_stock"] <= row["threshold_limit"],
        "stock_delta": stock_delta,
        "restock_gap": abs(stock_delta) if stock_delta < 0 else 0,
    }


def fetch_inventory() -> list[dict]:
    with db_lock:
        connection = get_db_connection()
        rows = connection.execute(
            """
            SELECT id, item_name, current_stock, threshold_limit, manager_email
            FROM inventory
            ORDER BY item_name COLLATE NOCASE ASC
            """
        ).fetchall()
        connection.close()

    return [serialize_item(row) for row in rows]


def email_alerts_configured() -> bool:
    return (
        EMAIL_SENDER.strip()
        and EMAIL_PASSWORD.strip()
        and EMAIL_SENDER != "your-email@gmail.com"
        and EMAIL_PASSWORD != "your-app-password"
    )


def build_low_stock_email(item: dict) -> EmailMessage:
    message = EmailMessage()
    message["Subject"] = f"Please restock {item['item_name']}"
    message["From"] = EMAIL_SENDER
    message["To"] = item["manager_email"]

    units_to_recover = item["restock_gap"] + 1 if item["is_low_stock"] else 0
    message.set_content(
        "\n".join(
            [
                "Smart Stock Alert",
                "",
                f"Item: {item['item_name']}",
                f"Current Stock: {item['current_stock']}",
                f"Threshold Limit: {item['threshold_limit']}",
                f"Units Needed To Go Above Threshold: {units_to_recover}",
                "",
                "Please restock this item as soon as possible.",
            ]
        )
    )
    return message


def send_low_stock_alert_email(item: dict) -> dict:
    if not email_alerts_configured():
        print(
            f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] "
            f"Email alert skipped for {item['item_name']}. "
            "Set EMAIL_SENDER and EMAIL_PASSWORD environment variables."
        )
        return {"status": "skipped"}

    message = build_low_stock_email(item)

    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=20) as smtp_client:
            smtp_client.ehlo()
            smtp_client.starttls(context=ssl.create_default_context())
            smtp_client.ehlo()
            smtp_client.login(EMAIL_SENDER, EMAIL_PASSWORD)
            smtp_client.send_message(message)

        print(
            f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] "
            f"Sent low-stock alert to {item['manager_email']} for {item['item_name']}."
        )
        return {"status": "sent"}
    except Exception as error:  # pragma: no cover - best-effort delivery
        print(
            f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] "
            f"Email delivery failed for {item['item_name']}: {error}"
        )
        return {"status": "failed", "error": str(error)}


def send_real_email_alert(item: dict) -> dict:
    return send_low_stock_alert_email(item)


def monitor_inventory_levels() -> None:
    items = fetch_inventory()
    currently_low_stock_ids: set[int] = set()
    alerted_low_stock_ids: set[int] = set()

    with alert_lock:
        for item in items:
            if item["is_low_stock"]:
                currently_low_stock_ids.add(item["id"])
                if item["id"] not in active_low_stock_alerts:
                    delivery_result = send_low_stock_alert_email(item)
                    if delivery_result["status"] in {"sent", "skipped"}:
                        alerted_low_stock_ids.add(item["id"])

        active_low_stock_alerts.intersection_update(currently_low_stock_ids)
        active_low_stock_alerts.update(alerted_low_stock_ids)


def parse_non_negative_int(value: object, field_name: str) -> int:
    if isinstance(value, bool):
        raise ValueError(f"{field_name} must be a whole number.")

    if isinstance(value, int):
        parsed_value = value
    elif isinstance(value, str):
        cleaned_value = value.strip()
        if cleaned_value == "":
            raise ValueError(f"{field_name} is required.")
        if cleaned_value.startswith("+"):
            cleaned_value = cleaned_value[1:]
        if not cleaned_value.isdigit():
            raise ValueError(f"{field_name} must be a whole number.")
        parsed_value = int(cleaned_value)
    else:
        raise ValueError(f"{field_name} must be a whole number.")

    if parsed_value < 0:
        raise ValueError(f"{field_name} must be zero or greater.")

    return parsed_value


def validate_inventory_payload(payload: dict) -> tuple[dict | None, str | None]:
    required_fields = ["item_name", "current_stock", "threshold_limit", "manager_email"]
    missing_fields = [field for field in required_fields if field not in payload]

    if missing_fields:
        return None, f"Missing required field(s): {', '.join(missing_fields)}"

    item_name = str(payload.get("item_name", "")).strip()
    manager_email = str(payload.get("manager_email", "")).strip()

    if not item_name:
        return None, "Item name is required."

    if not manager_email:
        return None, "Manager email is required."

    if "@" not in manager_email or "." not in manager_email.rsplit("@", 1)[-1]:
        return None, "Manager email must look like a valid email address."

    try:
        current_stock = parse_non_negative_int(payload.get("current_stock"), "current_stock")
        threshold_limit = parse_non_negative_int(payload.get("threshold_limit"), "threshold_limit")
    except ValueError as error:
        return None, str(error)

    return {
        "item_name": item_name,
        "current_stock": current_stock,
        "threshold_limit": threshold_limit,
        "manager_email": manager_email,
    }, None


def parse_positive_int(value: object, field_name: str) -> int:
    parsed_value = parse_non_negative_int(value, field_name)
    if parsed_value == 0:
        raise ValueError(f"{field_name} must be greater than zero.")
    return parsed_value


def validate_checkout_payload(payload: dict) -> tuple[list[dict] | None, str | None]:
    raw_cart = payload.get("cart")
    if not isinstance(raw_cart, list) or not raw_cart:
        return None, "cart must be a non-empty list."

    aggregated_quantities: dict[int, int] = {}

    for index, raw_item in enumerate(raw_cart, start=1):
        if not isinstance(raw_item, dict):
            return None, f"cart[{index}] must be an object."

        if "item_id" not in raw_item:
            return None, f"cart[{index}] is missing item_id."

        if "quantity" not in raw_item:
            return None, f"cart[{index}] is missing quantity."

        try:
            item_id = parse_positive_int(raw_item.get("item_id"), f"cart[{index}].item_id")
            quantity = parse_positive_int(raw_item.get("quantity"), f"cart[{index}].quantity")
        except ValueError as error:
            return None, str(error)

        aggregated_quantities[item_id] = aggregated_quantities.get(item_id, 0) + quantity

    normalized_cart = [
        {"item_id": item_id, "quantity": aggregated_quantities[item_id]}
        for item_id in sorted(aggregated_quantities)
    ]
    return normalized_cart, None


@app.before_request
def prepare_runtime() -> None:
    ensure_runtime_ready()


@app.after_request
def add_cors_headers(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS"
    return response


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/billing")
def billing():
    return render_template("billing.html")


@app.get("/api/health")
def health_check():
    email_mode = "live" if email_alerts_configured() else "not_configured"
    return jsonify(
        {
            "status": "ok",
            "scheduler_running": scheduler.running,
            "email_alerts_mode": email_mode,
            "email_sender": EMAIL_SENDER if email_alerts_configured() else "Not set",
        }
    )


@app.get("/api/inventory")
def get_inventory_items():
    return jsonify(fetch_inventory())


@app.post("/api/inventory")
def add_inventory_item():
    payload = request.get_json(silent=True) or {}
    item_data, error = validate_inventory_payload(payload)

    if error:
        return jsonify({"error": error}), 400

    with db_lock:
        connection = get_db_connection()
        cursor = connection.execute(
            """
            INSERT INTO inventory (item_name, current_stock, threshold_limit, manager_email)
            VALUES (?, ?, ?, ?)
            """,
            (
                item_data["item_name"],
                item_data["current_stock"],
                item_data["threshold_limit"],
                item_data["manager_email"],
            ),
        )
        connection.commit()
        item_id = cursor.lastrowid
        row = connection.execute(
            """
            SELECT id, item_name, current_stock, threshold_limit, manager_email
            FROM inventory
            WHERE id = ?
            """,
            (item_id,),
        ).fetchone()
        connection.close()

    monitor_inventory_levels()
    return jsonify(serialize_item(row)), 201


@app.post("/api/checkout")
def checkout_inventory_items():
    payload = request.get_json(silent=True) or {}
    cart_items, error = validate_checkout_payload(payload)

    if error:
        return jsonify({"error": error}), 400

    item_ids = [cart_item["item_id"] for cart_item in cart_items]
    placeholders = ", ".join(["?"] * len(item_ids))

    with db_lock:
        connection = get_db_connection()
        rows = connection.execute(
            f"""
            SELECT id, item_name, current_stock, threshold_limit, manager_email
            FROM inventory
            WHERE id IN ({placeholders})
            """,
            item_ids,
        ).fetchall()
        items_by_id = {row["id"]: row for row in rows}

        missing_item_ids = [item_id for item_id in item_ids if item_id not in items_by_id]
        if missing_item_ids:
            connection.close()
            return (
                jsonify(
                    {
                        "error": (
                            "Inventory item(s) not found: "
                            + ", ".join(str(item_id) for item_id in missing_item_ids)
                        )
                    }
                ),
                404,
            )

        insufficient_stock = []
        for cart_item in cart_items:
            item_row = items_by_id[cart_item["item_id"]]
            if cart_item["quantity"] > item_row["current_stock"]:
                insufficient_stock.append(
                    {
                        "item_id": item_row["id"],
                        "item_name": item_row["item_name"],
                        "available_stock": item_row["current_stock"],
                        "requested_quantity": cart_item["quantity"],
                    }
                )

        if insufficient_stock:
            connection.close()
            return (
                jsonify(
                    {
                        "error": "Insufficient stock for one or more items.",
                        "details": insufficient_stock,
                    }
                ),
                400,
            )

        purchased_units = 0
        for cart_item in cart_items:
            item_row = items_by_id[cart_item["item_id"]]
            updated_stock = item_row["current_stock"] - cart_item["quantity"]
            connection.execute(
                "UPDATE inventory SET current_stock = ? WHERE id = ?",
                (updated_stock, item_row["id"]),
            )
            purchased_units += cart_item["quantity"]

        connection.commit()

        updated_rows = connection.execute(
            f"""
            SELECT id, item_name, current_stock, threshold_limit, manager_email
            FROM inventory
            WHERE id IN ({placeholders})
            """,
            item_ids,
        ).fetchall()
        connection.close()

    updated_items = [serialize_item(row) for row in updated_rows]
    updated_items.sort(key=lambda item: item["item_name"].lower())

    low_stock_alerts = []
    with alert_lock:
        for item in updated_items:
            if item["is_low_stock"]:
                if item["id"] in active_low_stock_alerts:
                    continue

                delivery_result = send_real_email_alert(item)
                low_stock_alerts.append(
                    {
                        "item_id": item["id"],
                        "item_name": item["item_name"],
                        "delivery_status": delivery_result["status"],
                    }
                )

                if delivery_result["status"] in {"sent", "skipped"}:
                    active_low_stock_alerts.add(item["id"])
            else:
                active_low_stock_alerts.discard(item["id"])

    return jsonify(
        {
            "message": "Checkout completed.",
            "purchased_units": purchased_units,
            "items": updated_items,
            "low_stock_alerts": low_stock_alerts,
        }
    )


@app.put("/api/inventory/<int:item_id>/stock")
def update_stock(item_id: int):
    payload = request.get_json(silent=True) or {}

    if "current_stock" not in payload:
        return jsonify({"error": "current_stock is required."}), 400

    try:
        current_stock = parse_non_negative_int(payload["current_stock"], "current_stock")
    except ValueError as error:
        return jsonify({"error": str(error)}), 400

    with db_lock:
        connection = get_db_connection()
        existing = connection.execute(
            """
            SELECT id, item_name, current_stock, threshold_limit, manager_email
            FROM inventory
            WHERE id = ?
            """,
            (item_id,),
        ).fetchone()

        if existing is None:
            connection.close()
            return jsonify({"error": "Inventory item not found."}), 404

        connection.execute(
            "UPDATE inventory SET current_stock = ? WHERE id = ?",
            (current_stock, item_id),
        )
        connection.commit()
        updated = connection.execute(
            """
            SELECT id, item_name, current_stock, threshold_limit, manager_email
            FROM inventory
            WHERE id = ?
            """,
            (item_id,),
        ).fetchone()
        connection.close()

    with alert_lock:
        if current_stock > updated["threshold_limit"]:
            active_low_stock_alerts.discard(item_id)

    monitor_inventory_levels()
    return jsonify(serialize_item(updated))


@app.delete("/api/inventory/<int:item_id>")
def delete_inventory_item(item_id: int):
    with db_lock:
        connection = get_db_connection()
        existing = connection.execute(
            """
            SELECT id, item_name, current_stock, threshold_limit, manager_email
            FROM inventory
            WHERE id = ?
            """,
            (item_id,),
        ).fetchone()

        if existing is None:
            connection.close()
            return jsonify({"error": "Inventory item not found."}), 404

        connection.execute("DELETE FROM inventory WHERE id = ?", (item_id,))
        connection.commit()
        connection.close()

    with alert_lock:
        active_low_stock_alerts.discard(item_id)

    return jsonify({"deleted_item": serialize_item(existing)})


scheduler = BackgroundScheduler(daemon=True)
scheduler.add_job(
    monitor_inventory_levels,
    trigger="interval",
    minutes=1,
    id="inventory-monitor",
    replace_existing=True,
)


@atexit.register
def shutdown_scheduler() -> None:
    if scheduler.running:
        scheduler.shutdown(wait=False)


if __name__ == "__main__":
    ensure_runtime_ready()
    app.run(debug=True, use_reloader=False)
