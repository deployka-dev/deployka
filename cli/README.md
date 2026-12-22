# Deployka CLI

Deploy a project from your terminal to your Deployka account. Requires Node.js 20 or newer and an interactive terminal for the first deployment. API access is available to all Deployka accounts.

## Quick start

From your project directory:

```sh
npx deployka login
npx deployka deploy
```

The CLI opens Deployka in your browser. Sign in, type the eight-character code shown in the terminal (the approval page never prefills it from the URL), review the requesting client, platform, approximate IP, and 90-day token lifetime, then confirm that you started this login. The access token is stored in the operating system credential store when available. If it is unavailable, the CLI asks before saving a user-only token file; on Windows it resets inherited ACLs on the token directory and file and grants access to the current user's SID.

On first deploy, the CLI shows the files and archive size, asks you to confirm upload, asks for a project name, and prompts for ENV values separately with hidden input. It never reads `.env` files. The normal Deployka preflight and Free/Nano offer apply. If you receive an offer or join the Free queue, finish that step in the dashboard; the CLI does not create or pay an invoice itself.

## Commands

```sh
npx deployka login    # authorize this computer in the browser
npx deployka deploy   # create a project or update the project linked to this folder
npx deployka status   # show build, runtime, and health status
npx deployka logs     # show the latest redacted runtime logs
npx deployka logout   # revoke this CLI token and remove the local copy
```

Run `deploy` from the same project directory to update its linked Deployka project. The `.deployka/project.json` file contains only the project ID and Deployka API origin. Pending operation metadata contains an operation ID and hashes; it contains no token or ENV values. Keep `.deployka` in your local project folder and do not edit it by hand.

## Project files and ENV

The CLI builds the ZIP on your computer. Before upload it lists all included paths and the final size. It excludes `.git`, `.deployka`, `.env*`, credential files, SSH/cloud configuration, dependency directories, build outputs, caches, and symlinks. Filename filtering cannot detect every secret: review the complete list and remove sensitive files before confirming. The service limit is 20 MB compressed and 20 MB extracted, with at most 300 files. If a required runtime file is in an excluded build directory, move or generate it from source before deploying.

ENV values are never imported from local files. Enter them only at the hidden prompts during first deployment. To change project ENV later, use the project settings in the Deployka dashboard and reinstall the project.

SQLite path repair is not applied silently by the CLI. The dashboard shows a diff and asks before rewriting absolute SQLite paths; the CLI has no equivalent preview, so both first deploy and update keep the uploaded source unchanged. If a project needs paths under `/data`, use the dashboard's Replace ZIP flow and review the SQLite fix preview there.

## Troubleshooting

- **Login expired:** run `npx deployka login` again. Revoke unused devices from Dashboard → Settings → Authorized CLI devices.
- **Existing draft:** continue that draft in the dashboard; the CLI leaves its files and settings unchanged.
- **Free queue or Nano offer:** finish the choice in the dashboard, then run `npx deployka status` from the same folder.
- **Archive too large:** remove dependencies, generated output, caches, or other unnecessary files and retry.
- **Build or startup failed:** run `npx deployka logs`; the output is redacted. Fix the source or ENV, then run `npx deployka deploy` again.
- **Preflight needs attention:** fix the reported source or ENV issue, then run `npx deployka deploy` again. A failed CLI preflight creates no project, invoice, or server-side source snapshot; the reviewed files stay on your computer.
- **A deploy is still pending:** run `npx deployka status` before changing the source or ENV. This prevents a retry from silently becoming a second deployment.
- **No interactive terminal:** login, confirmation, and first-deploy ENV prompts require an interactive terminal.
- **Input ended before confirmation:** the CLI safely stops before upload. Re-run `npx deployka deploy` in a terminal and confirm the source list.

For account help and current plan details, see [Deployka documentation](https://deployka.dev/en/docs#cli). The Russian guide is at [deployka.dev/ru/docs#cli](https://deployka.dev/ru/docs#cli).

An agent skill with safe CLI/MCP deployment instructions is included at `skill/SKILL.md` in the npm package. Copy it into the skill directory supported by your coding agent; confirm each source upload yourself.
