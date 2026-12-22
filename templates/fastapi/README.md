# FastAPI Backend

A small Python API server built with FastAPI. It exposes `GET /health` and returns `{"status":"ok"}`.

## Environment variables

- `PORT` — Value requested by Deployka's template form; the starter listens on port 8000.

## Run locally

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

The included Dockerfile runs uvicorn on port 8000.

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/fastapi for details.
