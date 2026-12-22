# Express API

A small Node.js API server built with Express. It exposes `GET /health` and listens on `PORT` (default 8000).

## Environment variables

- `PORT` — Port to listen on. Defaults to 8000.

## Run locally

```sh
npm install
PORT=8000 node index.js
```

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/express for details.
