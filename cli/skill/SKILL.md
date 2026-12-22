---
name: deployka
description: Prepare, deploy, and troubleshoot projects on Deployka with its CLI or MCP server. Use when the user explicitly asks to deploy a local project to Deployka.
---

# Deployka CLI and MCP

Use this skill only for Deployka deployment work. The CLI/MCP API is available to all Deployka accounts.

## Choose a workflow

- For a direct terminal workflow, use the Deployka CLI.
- For an MCP-capable coding agent, configure Deployka MCP and use its project inspection and confirmation workflow.
- Before starting, check the current [Deployka docs](https://deployka.dev/en/docs#cli) for requirements and availability.

## Source and secrets

- Inspect the project and its start command before deployment. Never include `.env`, API keys, bot tokens, passwords, private keys, or production data in an archive.
- Filename filters are not a complete secret scanner. Review the complete file list shown immediately before upload and remove anything sensitive.
- Do not read `.env` files or ask the user to paste secrets into chat. Set ENV only through the documented private project settings or hidden CLI prompts.
- Never change a project binding or target project without confirming its identity with the user.

## Deployment

1. Ask the user to confirm the target project and that the reviewed source may be uploaded.
2. Use `npx deployka login` for device authorization. The user must type the terminal code into the approval page themselves, review the shown client/platform/approximate IP and 90-day lifetime, and approve only their own login.
3. Review the full source list and archive size. MCP upload requires a separate client confirmation; do not treat a general request to work on code as consent to upload.
4. After upload, inspect the operation status and relevant redacted logs. A `running` state alone does not prove that the application works; verify its actual response when the project has a suitable health check.
5. Do not start checkout, spend funds, change plans, or accept a paid offer on the user's behalf. Direct the user to the dashboard for any Free/Nano choice or payment.

## Unknown upload result

- If a request times out, the connection drops, or MCP reports an unknown result, do not submit another deployment.
- Call MCP `get_status` with the exact `operation_id` returned by the upload and wait for a terminal result. A queued or deploying state is not terminal.
- If the operation cannot be found or local MCP recovery is blocked, stop and contact Deployka support with the operation ID. Do not delete the pending journal or invent a new operation ID to retry.

## MCP configuration

Log in once under the same OS account that runs the MCP client, then configure:

Install the packages in the project first so the version is pinned in your lockfile:

```sh
npm install --save-dev deployka deployka-mcp
```

For Claude Code, copy the included skill into the project:

```sh
mkdir -p .claude/skills/deployka
cp node_modules/deployka/skill/SKILL.md .claude/skills/deployka/SKILL.md
```

For Codex, use `.agents/skills/deployka/SKILL.md` instead.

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

The MCP pending-operation journal currently requires private POSIX storage. Do not claim MCP upload support on Windows until the package documentation and platform tests confirm it. CLI Windows support and MCP Windows support are separate.
