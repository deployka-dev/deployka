# Data Parser

A Python script that fetches a web page on a five-field UTC cron schedule and prints its title. It runs once immediately at startup.

## Environment variables

- `URL` — Page to fetch. Defaults to `https://example.com`.
- `SCHEDULE` — Five-field cron expression in UTC. Defaults to `*/5 * * * *`.

## Run locally

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
URL="https://example.com" SCHEDULE="*/5 * * * *" python main.py
```

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/parser for details.
