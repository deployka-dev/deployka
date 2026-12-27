# Deployka

Deployka is a hosting platform for Telegram bots, web applications, APIs, and AI
agents. This repository contains the open-source Deployka CLI, MCP server,
starter templates, and an example AI Telegram bot. The hosted Deployka service
itself is not part of this repository.

- Website: [deployka.dev](https://deployka.dev)
- Documentation: [deployka.dev/en/docs](https://deployka.dev/en/docs)

## Repository layout

| Path | Contents |
| --- | --- |
| [`cli/`](cli/) | `deployka` CLI package (Node.js 20+) |
| [`mcp/`](mcp/) | `deployka-mcp` stdio MCP server (Node.js 20+) |
| [`templates/`](templates/) | Starter projects and their setup notes |
| [`examples/ai-telegram-bot/`](examples/ai-telegram-bot/) | Small aiogram bot with SQLite counter and tests |

## Quick start: CLI

Requires Node.js 20 or newer and an interactive terminal for login,
confirmation, and first-deploy ENV prompts.

```sh
npx deployka login
npx deployka deploy
```

The CLI builds the ZIP locally, shows the included files and archive size, and
asks you to confirm the upload before sending anything. It does not read `.env`
files; ENV values are entered at hidden prompts. Other commands:

```sh
npx deployka status   # show build, runtime, and health status
npx deployka logs     # show the latest redacted runtime logs
npx deployka logout   # revoke the CLI token and remove the local copy
```

See [`cli/README.md`](cli/README.md) for project file filtering, ENV handling,
the agent skill in `cli/skill/SKILL.md`, and troubleshooting.

## Quick start: MCP

The MCP server uses the same CLI login and exposes `inspect_project`,
`prepare_deploy`, `deploy_project`, `get_status`, and `get_logs` over stdio.
Log in first with `npx deployka login`, then configure your MCP client:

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

`prepare_deploy` creates an in-memory ZIP only. `deploy_project` requires
interactive client confirmation showing the file paths before upload; source is
never supplied as a tool argument. MCP never starts payment. If an upload
result is unknown, `get_status` with the operation ID must reach a terminal
status before another upload. See [`mcp/README.md`](mcp/README.md) for details,
including the current POSIX storage requirement for the pending-operation
journal.

## Glama listing

[![deployka-mcp MCP server](https://glama.ai/mcp/servers/deployka-dev/deployka/badges/score.svg)](https://glama.ai/mcp/servers/deployka-dev/deployka)

The [Glama listing of deployka-mcp](https://glama.ai/mcp/servers/deployka-dev/deployka) shows the server's tools and quality score. You can try the server with [MCP Inspector](https://glama.ai/mcp/inspector).

## Templates

Every folder under [`templates/`](templates/) is a starter project generated
from Deployka's template definitions, with a short README and a `.env.example`
listing the ENV names (values are empty). Templates that deploy third-party
upstream repositories or images are not included.

| Template | ID | Stack | ENV fields |
| --- | --- | --- | --- |
| AI Chatbot (Claude) | `ai-claude` | Python / aiogram + Anthropic | `ANTHROPIC_API_KEY`, `BOT_TOKEN` |
| AI Chatbot (OpenAI) | `ai-openai` | Python / aiogram + OpenAI | `OPENAI_API_KEY`, `BOT_TOKEN` |
| API MVP | `api-mvp` | FastAPI + SQLite | `PORT` |
| Cron Python Script | `cron` | Python / croniter | `SCHEDULE` |
| Discord Bot | `discord-bot` | Python / discord.py | `DISCORD_TOKEN` |
| Discord Bot (C#) | `discord-bot-cs` | C# / Discord.Net | `DISCORD_TOKEN` |
| Discord Bot (JavaScript) | `discord-bot-js` | Node.js / discord.js | `DISCORD_TOKEN` |
| WhatsApp Bot | `whatsapp-bot` | Node.js / Baileys | — |
| ASP.NET API | `dotnet-api` | C# / .NET 8 | `PORT` |
| ASP.NET Web App | `dotnet-web` | C# / ASP.NET | `PORT` |
| Express API | `express` | Node.js / Express | `PORT` |
| FastAPI Backend | `fastapi` | Python / FastAPI | `PORT` |
| Flask App | `flask` | Python / Flask | `PORT` |
| Go API | `go-api` | Go / net/http | `PORT` |
| Landing Page | `landing` | HTML / nginx | — |
| NestJS API | `nestjs` | Node.js / NestJS | `PORT` |
| Next.js App | `nextjs` | React / Next.js | `PORT` |
| Nuxt App | `nuxt` | Vue / Nuxt 3 | `PORT` |
| Data Parser | `parser` | Python / requests + BeautifulSoup | `URL`, `SCHEDULE` |
| RAG Chatbot Lite | `rag-chatbot` | Python / aiogram + OpenAI | `API_KEY`, `BOT_TOKEN` |
| React SPA | `react-spa` | React / Vite | — |
| Rust API | `rust-api` | Rust / Actix Web | `PORT` |
| Telegram Bot | `tg-bot` | Python / aiogram | `BOT_TOKEN` |
| Telegram Bot (C#) | `tg-bot-csharp` | C# / Telegram.Bot | `BOT_TOKEN` |
| Telegram Bot (Node.js) | `tg-bot-node` | Node.js / Telegraf | `BOT_TOKEN` |
| Telegram Bot + SQLite | `tg-bot-sqlite` | Python / aiogram + SQLite | `BOT_TOKEN` |
| Telegram Mini App | `tg-miniapp` | Python / FastAPI backend | `BOT_TOKEN`, `WEBAPP_URL` |
| Webhook Receiver | `webhook` | Python / FastAPI | `SECRET_KEY` |

## License

MIT. See [`LICENSE`](LICENSE). Security reports go to
[support@deployka.dev](mailto:support@deployka.dev), not public issues; see
[`SECURITY.md`](SECURITY.md).
