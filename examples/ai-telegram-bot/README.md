# AI Telegram bot example

A small Python Telegram bot built with aiogram. It keeps an aggregate `/start`
counter in SQLite and stores no Telegram user identifiers or message contents.

## Files

- `bot.py` — bot code
- `test_bot.py` — local tests
- `requirements.txt` — dependencies
- `Procfile` — start command (`python bot.py`)

## Run locally

```sh
pip install -r requirements.txt
BOT_TOKEN=... DB_PATH=./bot.db python bot.py
python -m unittest test_bot.py
```

## Deploy on Deployka

Upload only `bot.py`, `requirements.txt`, and `Procfile` as a ZIP, or run
`npx deployka deploy` from this folder and confirm the file list. Set
`BOT_TOKEN` in the project ENV and `DB_PATH=/data/bot.db`. The start command is
`python bot.py`. Never add `.env`, tokens, or a local virtual environment to the
archive.

Send `/start`, note the saved count, restart the project, and send `/start`
again. The count must increase. Do not run two polling processes with the same
token.

Replacing the ZIP keeps the project's `/data`. Deleting the project deletes its
data.
