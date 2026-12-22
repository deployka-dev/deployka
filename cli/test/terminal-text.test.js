import assert from "node:assert/strict";
import test from "node:test";
import { safeTerminalMultiline, safeTerminalText } from "../src/terminal-text.js";

test("terminal output strips escapes and control characters", () => {
  assert.equal(safeTerminalText("\u001b[31mred\u001b[0m"), "?[31mred?[0m");
  assert.equal(safeTerminalText("ok\nnext"), "ok?next");
});

test("multi-line output keeps line breaks for logs but strips escapes", () => {
  assert.equal(
    safeTerminalMultiline("line\u001b[2J\nnext\tvalue"),
    "line?[2J\nnext\tvalue",
  );
});
