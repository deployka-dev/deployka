# API MVP

A FastAPI service with SQLite storage. It exposes `GET /health`, `GET /items`, and `POST /items?name=...`, and stores data in `/data/app.db`.

## Environment variables

- `PORT` — Value requested by Deployka's template form; the starter Dockerfile listens on port 8000.

## Run locally

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

The starter opens `/data/app.db`. On Deployka `/data` is the project's persistent volume; for a local run, create `/data` and make it writable (or adjust the path for the test).

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/api-mvp for details.
