# Cron Python Script

A Python script that runs a job immediately at startup and then on a five-field cron schedule in UTC.

## Environment variables

- `SCHEDULE` — Five-field cron expression in UTC. Defaults to `*/5 * * * *`.

## Run locally

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
SCHEDULE="*/5 * * * *" python main.py
```

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/cron for details.
