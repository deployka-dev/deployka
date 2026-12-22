# AI Chatbot (OpenAI)

A Telegram bot built with aiogram that sends each incoming message to the OpenAI API and returns the reply.

## Environment variables

- `OPENAI_API_KEY` — OpenAI API key.
- `BOT_TOKEN` — Telegram bot token from @BotFather.

## Run locally

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
OPENAI_API_KEY=... BOT_TOKEN=... python main.py
```

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/ai-openai for details.
