# Telegram Bot + SQLite

A Python Telegram bot (aiogram) with a SQLite database. It stores one message counter per Telegram user in `/data/bot.db`.

## Environment variables

- `BOT_TOKEN` — Telegram bot token from @BotFather.

## Run locally

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
BOT_TOKEN=... python main.py
```

The starter opens `/data/bot.db`. On Deployka `/data` is the project's persistent volume; for a local run, create `/data` and make it writable (or adjust the path for the test).

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/tg-bot-sqlite for details.
