# Contributing to Deployka

Thanks for improving the Deployka CLI, MCP server, templates, and examples.

- Open an issue to discuss large changes before starting work.
- Keep changes focused and follow the existing code style.
- For `cli/` or `mcp/` changes, run `npm ci`, `npm test`, and `npm run check` in
  the affected package. Check `npm pack --dry-run` if package contents change.
- For template changes, check Python files with `python3 -m py_compile` and
  JavaScript files with `node --check` where supported, and parse JSON files.
- Update documentation when behavior changes, and keep `mcp/server.json`
  `version` equal to `mcp/package.json`.
- Never commit `.env` files, tokens, private keys, personal data, or other
  secrets. Filename filters do not detect every secret.

Report security issues privately as described in `SECURITY.md`. By
contributing, you agree that your contributions are licensed under the MIT
License in `LICENSE`.
