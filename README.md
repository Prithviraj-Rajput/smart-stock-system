# Inventory Pulse

This project is a Flask + SQLite inventory dashboard with automatic low-stock monitoring.

## Fastest way to open it on Windows

Double-click:

`launch_inventory_dashboard.bat`

That script will:

- create the local `.venv` if needed
- install Flask and APScheduler
- start the Flask server
- open the dashboard in your browser

## Important

Do not open `templates/index.html` by itself if you want full backend features.

The dashboard works best at:

`http://127.0.0.1:5000`

## Turn On Real Reminder Emails

The app can send real low-stock reminder emails to the owner address on each product.

Set these environment variables in PowerShell:

```powershell
setx EMAIL_SENDER "yourgmail@gmail.com"
setx EMAIL_PASSWORD "your-16-char-gmail-app-password"
setx SMTP_HOST "smtp.gmail.com"
setx SMTP_PORT "587"
```

Then fully close and reopen VS Code/terminal, and restart the app.

The app reads these variables at startup and uses them for automatic low-stock emails.

If `EMAIL_SENDER` and `EMAIL_PASSWORD` are missing, the app stays in preview mode and prints the reminder to the console instead.

## Manual run

```powershell
.\.venv\Scripts\python app.py
```

Then open:

`http://127.0.0.1:5000`
