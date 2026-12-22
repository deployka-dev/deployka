# React SPA

A React single-page app built with Vite and served by nginx from the included Dockerfile. It serves `index.html` for nested routes.

## Environment variables

This starter uses no environment variables.

## Run locally

```sh
npm install
npm run build
npx vite preview
```

The included Dockerfile builds the app into `dist` and copies it to nginx with the provided `nginx.conf`.

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/react-spa for details.
