# Smart Stock Netlify Setup

## Required Environment Variables

Set these in Netlify site settings:

- `EMAIL_SENDER` = your Gmail address (example: `you@gmail.com`)
- `EMAIL_PASSWORD` = your 16-character Gmail App Password

Optional:

- `SMTP_HOST` = `smtp.gmail.com`
- `SMTP_PORT` = `587`
- `ALERT_TRIGGER_TOKEN` = custom trigger token for `/api/trigger-alerts` auth  
  If omitted, the app uses a built-in fallback token.

## Trigger Flow

- Secure endpoint: `POST /api/trigger-alerts`
- Scheduled job: `monitor-inventory` (runs every minute, UTC CRON `*/1 * * * *`)
- Scheduler calls the trigger endpoint with `x-trigger-token` header.

