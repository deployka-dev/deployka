# Deployka

Deployka — платформа хостинга для Telegram-ботов, веб-приложений, API и
AI-агентов. В этом репозитории — открытые исходники CLI, MCP-сервера,
стартовых шаблонов и примера AI-бота; сам облачный сервис Deployka сюда не
входит.

## Быстрый старт

CLI (нужен Node.js 20+):

```sh
npx deployka login
npx deployka deploy
```

Другие команды: `npx deployka status`, `npx deployka logs`,
`npx deployka logout`. CLI собирает архив локально, показывает список файлов
и запрашивает подтверждение перед загрузкой; файлы `.env` не читаются.

MCP-сервер использует тот же вход CLI. Пример конфигурации:

```json
{
  "mcpServers": {
    "deployka": {
      "command": "npx",
      "args": ["--yes", "deployka-mcp"],
      "cwd": "/absolute/path/to/your/project"
    }
  }
}
```

Шаблоны лежат в [`templates/`](templates/), таблица шаблонов — в
[README.md](README.md). Документация: [deployka.dev/ru/docs](https://deployka.dev/ru/docs).
Сайт: [deployka.dev](https://deployka.dev). Лицензия MIT.

## Карточка в Glama

[![deployka-mcp MCP server](https://glama.ai/mcp/servers/deployka-dev/deployka/badges/score.svg)](https://glama.ai/mcp/servers/deployka-dev/deployka)

[Карточка deployka-mcp в Glama](https://glama.ai/mcp/servers/deployka-dev/deployka): список инструментов и оценка качества. Проверить сервер можно через [MCP Inspector](https://glama.ai/mcp/inspector).
