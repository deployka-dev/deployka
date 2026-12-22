# Telegram Bot (Node.js)

A Telegram bot built with Node.js and Telegraf. It replies to `/start` and echoes text messages.

## Environment variables

- `BOT_TOKEN` — Telegram bot token from @BotFather.

## Run locally

```sh
npm install
BOT_TOKEN=... node index.js
```

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/tg-bot-node for details.
