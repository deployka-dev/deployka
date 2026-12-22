# Deployka MCP

Local stdio MCP server for inspecting, preparing, and deploying the current project to Deployka. Requires Node.js 20+ and an existing Deployka CLI login.

Website: https://deployka.dev

## Status

The npm package name is `deployka-mcp`. Deployka API access is available to all accounts.

## Local development

From this repository:

```sh
cd cli && npm install
node src/index.js login
cd ../mcp && npm install
node src/index.js
```

Use `npx deployka login` before configuring the MCP server.

The server uses the same revoked-capable token as `Deployka CLI`, stored in the operating system credential store. It can read the CLI's explicitly approved user-only token file on POSIX systems. On Windows, system credential storage is required. It never reads `.env` files or receives credentials as tool arguments.

Example client configuration using the published package:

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

The server exposes `inspect_project`, `prepare_deploy`, `deploy_project`, `get_status`, and `get_logs`. `prepare_deploy` only creates a local in-memory ZIP. `deploy_project` requires the MCP client to present an interactive confirmation showing the file paths; clients without elicitation support cannot upload source. Review every path before accepting: filename filters cannot identify every secret. The archive is capped at 20 MB and 300 files, and expires after 10 minutes. Payment is never initiated by MCP; Deployka's normal Free, queue, or Nano workflow applies after upload.

An upload with an unknown result blocks further uploads from that workspace. Use `get_status` with the operation ID reported by the server and wait for a terminal status before preparing another upload. If the operation cannot be found, contact support rather than retrying blindly. The pending-operation journal currently requires verifiably private POSIX storage, so MCP uploads are unavailable on Windows until equivalent storage is implemented and tested.

For a new project, pass `project_name` to `prepare_deploy`. For an existing project, pass its Deployka `project_id`. A deploy only uses the preparation held by this server process; paths and archive bytes cannot be supplied by the model.

`prepare_deploy` does not accept ENV values. If preflight reports a missing ENV name, add that value in the project settings in the Deployka dashboard, then prepare the deploy again. A failed preflight creates no project, invoice, or stored source snapshot. SQLite path repair is not applied silently; use the dashboard's Replace ZIP flow, which shows a diff before rewriting, if a project needs it.

## Checks

```sh
npm test
npm run check
```

## Registry metadata

`server.json` in this directory describes the npm package for the official MCP
Registry (`io.github.deployka-dev/deployka-mcp`). Keep `version` equal to
`package.json`.
