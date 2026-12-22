# ASP.NET Web App

A small C# web app built with ASP.NET on .NET 8. It serves an HTML page on `0.0.0.0:8000`.

## Environment variables

- `PORT` — Value requested by Deployka's template form; the starter listens on port 8000.

## Run locally

```sh
dotnet restore app.csproj
dotnet run --project app.csproj --no-launch-profile
```

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Enter the environment values when prompted for a new project, or set them in the project settings in the Deployka dashboard for an existing project. See https://deployka.dev/en/docs/templates/dotnet-web for details.
