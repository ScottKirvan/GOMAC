import { execSync, spawn, type ChildProcess } from "node:child_process";

/**
 * Start a CLI binary with `args`. Never put user content in `args` — write it to stdin instead.
 */
export function launchCli(
  binaryPath: string,
  args: string[],
  cwd: string,
  baseEnv: Record<string, string>,
): ChildProcess {
  const env = { ...baseEnv };
  delete env["CLAUDECODE"];

  if (process.platform === "win32") {
    const ps = (s: string) => `'${s.replace(/'/g, "''")}'`;
    const psCmd = `& ${ps(binaryPath)} ${args.map(ps).join(" ")}`;
    return spawn("powershell.exe", ["-NonInteractive", "-Command", psCmd], {
      cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      shell: false,
      windowsHide: true,
    });
  }

  return spawn(binaryPath, args, {
    cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"],
    shell: false,
  });
}

/**
 * Run a CLI to completion and resolve with its stdout.
 */
export async function runCli(
  binaryPath: string,
  args: string[],
  cwd: string,
  env: Record<string, string>,
  timeoutMs: number,
  stdin = "",
): Promise<string> {
  return (await runCliCapture(binaryPath, args, cwd, env, timeoutMs, stdin)).stdout;
}

/**
 * Like runCli, but resolves with both stdout and stderr.
 */
export function runCliCapture(
  binaryPath: string,
  args: string[],
  cwd: string,
  env: Record<string, string>,
  timeoutMs: number,
  stdin = "",
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let proc: ChildProcess;
    try {
      proc = launchCli(binaryPath, args, cwd, env);
    } catch (e) {
      reject(e instanceof Error ? e : new Error(String(e)));
      return;
    }

    let out = "";
    let errText = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      killProcess(proc);
      reject(new Error(`timed out after ${timeoutMs} ms`));
    }, timeoutMs);

    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    proc.stdout?.on("data", (chunk: Buffer) => {
      out += chunk.toString();
    });
    proc.stderr?.on("data", (chunk: Buffer) => {
      errText += chunk.toString();
    });
    proc.on("error", (e) => settle(() => reject(e)));
    proc.on("close", (code) =>
      settle(() => {
        if (code === 0) {
          resolve({ stdout: out, stderr: errText });
        } else {
          const detail = errText.trim() ? `: ${errText.trim().slice(0, 200)}` : "";
          reject(new Error(`exit code ${code}${detail}`));
        }
      }),
    );

    if (stdin) proc.stdin?.write(stdin, "utf8");
    proc.stdin?.end();
  });
}

/**
 * Kill a spawned CLI process and its process tree.
 */
export function killProcess(proc: ChildProcess): void {
  if (!proc.pid) return;
  if (process.platform === "win32") {
    try {
      execSync(`taskkill /F /T /PID ${proc.pid}`, { stdio: "ignore" });
    } catch {
      // Process may have already exited.
    }
  } else {
    try {
      proc.kill("SIGTERM");
    } catch {
      // Process may have already exited.
    }
  }
}
