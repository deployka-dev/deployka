# Flask App

A small Python web app built with Flask. It exposes `GET /health` and returns `{"status":"ok"}`.

## Environment variables

- `PORT` — Value requested by Deployka's template form; the included Dockerfile runs gunicorn on port 5000.

## Run locally

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
gunicorn main:app --bind 0.0.0.0:5000
```

The included Dockerfile runs gunicorn on port 5000.

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/flask for details.
