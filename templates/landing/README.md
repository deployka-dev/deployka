# Landing Page

A static HTML landing page served by nginx from the included Dockerfile.

## Environment variables

This starter uses no environment variables.

## Run locally

```sh
open index.html
```

To test the included nginx image locally: `docker build -t landing . && docker run --rm -p 8080:80 landing`.

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/landing for details.
