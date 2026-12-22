# Webhook Receiver

A FastAPI endpoint that accepts `POST /webhook` when the `X-Webhook-Secret` header matches `SECRET_KEY`.

## Environment variables

- `SECRET_KEY` — Shared secret checked against the `X-Webhook-Secret` request header.

## Run locally

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
SECRET_KEY=... uvicorn main:app --host 0.0.0.0 --port 8000
```

If `SECRET_KEY` is missing, the starter returns HTTP 503.

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/webhook for details.
