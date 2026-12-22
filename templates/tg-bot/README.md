# Telegram Bot

A minimal Telegram bot written in Python with aiogram. It replies to `/start` and echoes other text messages.

## Environment variables

- `BOT_TOKEN` — Telegram bot token from @BotFather.

## Run locally

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
BOT_TOKEN=... python main.py
```

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/tg-bot for details.
