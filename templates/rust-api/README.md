# Rust API

A small Rust HTTP API built with Actix Web. It exposes `GET /health` and listens on port 8000.

## Environment variables

- `PORT` — Value requested by Deployka's template form; the starter listens on port 8000.

## Run locally

```sh
cargo run
```

The included Dockerfile builds the release binary and runs it on port 8000.

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/rust-api for details.
