# RAG Chatbot Lite

A Telegram bot built with aiogram that keeps the last few conversation turns per chat in memory and sends them to the OpenAI API. The history is in-process and not persisted.

## Environment variables

- `API_KEY` — OpenAI API key.
- `BOT_TOKEN` — Telegram bot token from @BotFather.

## Run locally

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
API_KEY=... BOT_TOKEN=... python main.py
```

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/rag-chatbot for details.
