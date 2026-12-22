# Telegram Bot (C#)

A Telegram bot built with C# on .NET 8 and Telegram.Bot. It echoes incoming text messages.

## Environment variables

- `BOT_TOKEN` — Telegram bot token from @BotFather.

## Run locally

```sh
dotnet restore app.csproj
BOT_TOKEN=... dotnet run --project app.csproj --no-launch-profile
```

The included Dockerfile uses the .NET 8 SDK image and builds on start.

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/tg-bot-csharp for details.
