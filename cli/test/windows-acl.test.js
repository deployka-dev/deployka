import assert from "node:assert/strict";
import test from "node:test";
import {
  currentWindowsPrincipalSid,
  restrictWindowsAcl,
} from "../src/windows-acl.js";

test("Windows principal lookup parses a SID without depending on localized account names", () => {
  const calls = [];
  const sid = currentWindowsPrincipalSid((command, args, options) => {
    calls.push({ command, args, options });
    return '"COMPUTER\\alice","S-1-5-21-12-34-56-1001"';
  });

  assert.equal(sid, "S-1-5-21-12-34-56-1001");
  assert.deepEqual(calls[0].args, ["/user", "/fo", "csv", "/nh"]);
  assert.deepEqual(calls[0].options.stdio, ["ignore", "pipe", "ignore"]);
});

test("Windows credential ACL removes inherited and explicit grants before granting the current user", () => {
  const calls = [];
  const execFile = (command, args, options) => {
    calls.push({ command, args, options });
  };
  const common = {
    principalSid: "S-1-5-21-12-34-56-1001",
    execFile,
  };

  restrictWindowsAcl("C:\\Users\\alice\\.config\\deployka", {
    ...common,
    directory: true,
  });
  restrictWindowsAcl("C:\\Users\\alice\\.config\\deployka\\token", common);

  assert.deepEqual(calls.map(({ command, args }) => [command, args]), [
    ["icacls.exe", ["C:\\Users\\alice\\.config\\deployka", "/reset"]],
    [
      "icacls.exe",
      [
        "C:\\Users\\alice\\.config\\deployka",
        "/inheritance:r",
        "/grant:r",
        "*S-1-5-21-12-34-56-1001:(OI)(CI)F",
      ],
    ],
    [
      "icacls.exe",
      ["C:\\Users\\alice\\.config\\deployka\\token", "/reset"],
    ],
    [
      "icacls.exe",
      [
        "C:\\Users\\alice\\.config\\deployka\\token",
        "/inheritance:r",
        "/grant:r",
        "*S-1-5-21-12-34-56-1001:F",
      ],
    ],
  ]);
  assert.ok(calls.every((call) => call.options.windowsHide));
  assert.ok(calls.every((call) => call.options.stdio === "ignore"));
});

test("Windows ACL refuses to run without a valid SID", () => {
  let invoked = false;
  assert.throws(
    () => restrictWindowsAcl("token", { principalSid: "Everyone", execFile: () => { invoked = true; } }),
    /verified user SID/,
  );
  assert.equal(invoked, false);
});
