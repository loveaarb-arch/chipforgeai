import { spawn } from "node:child_process";
import { access, mkdtemp, realpath, rm } from "node:fs/promises";
import { constants } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

const TOOLS = ["yosys", "nextpnr-ice40", "icepack", "iverilog", "vvp", "ghdl", "bash", "bwrap", "unshare", "prlimit"] as const;
type Tool = typeof TOOLS[number];
let paths: Partial<Record<Tool, string>> = {};

async function resolveTool(tool: Tool) {
  if (paths[tool]) return paths[tool]!;
  let fallback: string | undefined;
  for (const directory of (process.env.PATH ?? "").split(delimiter)) {
    const candidate = join(directory, tool);
    try {
      await access(candidate, constants.X_OK);
      const resolved = await realpath(candidate);
      if (resolved.startsWith("/nix/store/")) {
        paths[tool] = resolved;
        return resolved;
      }
      fallback ??= resolved;
    } catch { /* Try the next executable search directory. */ }
  }
  if (fallback) { paths[tool] = fallback; return fallback; }
  throw new Error(`Required open-source tool is unavailable: ${tool}`);
}

export interface ToolResult { code: number; log: string; durationMs: number }

/** No inherited credentials, host home, /proc, network, or user-provided shell. */
export async function runIsolated(work: string, tool: Tool, args: string[], timeoutMs = 60_000): Promise<ToolResult> {
  const resolved = await Promise.all(TOOLS.map(resolveTool));
  const executable = await resolveTool(tool);
  const shell = await resolveTool("bash");
  const toolPath = [...new Set(resolved.map(dirname))].join(":");
  const command = await resolveTool("prlimit");
  const argv = [
    // RLIMIT_NPROC counts the workspace's shared UID, including Node/Metro
    // threads. Keep a bound without denying normal builds before they start.
    "--as=3221225472", "--cpu=75", "--fsize=33554432", "--nofile=128", "--nproc=512", "--",
    await resolveTool("unshare"), "-Ur", await resolveTool("bwrap"),
    "--unshare-all", "--die-with-parent", "--new-session",
    "--ro-bind", "/nix/store", "/nix/store", "--dev", "/dev",
    // This runtime forbids procfs mounts. Yosys locates its installed data
    // files via this symlink; expose only the selected executable, not host proc.
    "--dir", "/proc/self", "--symlink", executable, "/proc/self/exe",
    "--tmpfs", "/tmp", "--dir", "/bin", "--ro-bind", shell, "/bin/sh",
    "--bind", work, "/work", "--chdir", "/work", "--clearenv",
    "--setenv", "PATH", toolPath, "--setenv", "HOME", "/tmp", "--setenv", "LANG", "C",
    "--", executable, ...args,
  ];
  const started = Date.now();
  return new Promise((resolve) => {
    let log = "";
    let forced = false;
    const child = spawn(command, argv, {
      env: { PATH: toolPath, LANG: "C" }, stdio: ["ignore", "pipe", "pipe"], detached: true,
    });
    const stop = () => {
      forced = true;
      try { if (child.pid) process.kill(-child.pid, "SIGKILL"); } catch { /* Already exited. */ }
    };
    const timer = setTimeout(stop, timeoutMs);
    const capture = (data: Buffer) => {
      if (log.length + data.length > 350_000) { log += "\nOutput limit reached; build stopped."; stop(); return; }
      log += data.toString("utf8");
    };
    child.stdout.on("data", capture);
    child.stderr.on("data", capture);
    child.once("error", () => {
      clearTimeout(timer);
      resolve({ code: -1, log: "The isolated build process could not start.", durationMs: Date.now() - started });
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      // Do not expose host filesystem paths in downloadable tool logs.
      const safeLog = log.replace(/\/nix\/store\/[^\s"'()]+/g, "[toolchain]")
        .replaceAll(work, "/work").slice(0, 350_000);
      resolve({ code: forced ? -1 : code ?? -1,
        log: forced ? `${safeLog}\nResource or time limit reached.` : safeLog,
        durationMs: Date.now() - started });
    });
  });
}

let checked: Promise<boolean> | null = null;
export function isolationAvailable(): Promise<boolean> {
  checked ??= (async () => {
    const work = await mkdtemp(join(tmpdir(), "chipforge-isolation-"));
    try {
      const result = await runIsolated(work, "bash", ["-c",
        "test ! -e /home/runner/workspace && test ! -e /proc/self/environ && test -z \"$SESSION_SECRET\" && test -z \"$CLERK_SECRET_KEY\""], 8_000);
      return result.code === 0;
    } catch { return false; }
    finally { await rm(work, { recursive: true, force: true }); }
  })();
  return checked;
}
