# NestJS API

A Node.js API server built with NestJS. It exposes `GET /health` and listens on `PORT` (default 8000).

## Environment variables

- `PORT` — Port to listen on. Defaults to 8000.

## Run locally

```sh
npm install
npm run build
PORT=8000 npm run start
```

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/nestjs for details.
