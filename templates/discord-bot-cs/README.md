# Discord Bot (C#)

A Discord bot built with C# on .NET 8 and Discord.Net. It replies `pong` to `!ping`.

## Environment variables

- `DISCORD_TOKEN` — Discord bot token from the Discord Developer Portal.

## Run locally

```sh
dotnet restore app.csproj
DISCORD_TOKEN=... dotnet run --project app.csproj --no-launch-profile
```

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/discord-bot-cs for details.
