import { execFileSync } from "node:child_process";

export function currentWindowsPrincipalSid(execFile = execFileSync) {
  const output = execFile("whoami.exe", ["/user", "/fo", "csv", "/nh"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
  });
  const sid = output.match(/S-\d+(?:-\d+)+/i)?.[0];
  if (!sid) throw new Error("Could not determine the current Windows user SID.");
  return sid;
}

export function restrictWindowsAcl(
  target,
  { principalSid, directory = false, execFile = execFileSync },
) {
  if (!/^S-\d+(?:-\d+)+$/i.test(principalSid || "")) {
    throw new Error("Refusing to set credential ACL without a verified user SID.");
  }
  const options = { stdio: "ignore", windowsHide: true };
  execFile("icacls.exe", [target, "/reset"], options);
  const inheritance = directory ? "(OI)(CI)" : "";
  execFile(
    "icacls.exe",
    [target, "/inheritance:r", "/grant:r", `*${principalSid}:${inheritance}F`],
    options,
  );
}
