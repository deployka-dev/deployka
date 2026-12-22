# Nuxt App

A Nuxt 3 app with one starter page. The included Dockerfile sets `NITRO_PORT=8000` and `NITRO_HOST=0.0.0.0`.

## Environment variables

- `PORT` — Value requested by Deployka's template form; the included Dockerfile listens on port 8000.

## Run locally

```sh
npm install
npm run build
npm run start
```

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/nuxt for details.
