# Telegram Mini App Backend

A FastAPI backend for a Telegram Mini App. It serves a small status page and validates Telegram WebApp `initData` using HMAC-SHA256.

## Environment variables

- `BOT_TOKEN` — Telegram bot token used to verify Telegram WebApp initData.
- `WEBAPP_URL` — Public URL of the Mini App frontend.

## Run locally

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
BOT_TOKEN=... uvicorn main:app --host 0.0.0.0 --port 8000
```

The starter backend reads `BOT_TOKEN`. Deployka's template form also asks for `WEBAPP_URL`, the address of your Mini App frontend; the current starter code does not read it.

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/tg-miniapp for details.
