import { spawn, type ChildProcess } from "node:child_process";

/**
 * Start a CLI binary with `args` on Linux. User content goes to stdin, never `args`.
 */
export function launchCli(
  binaryPath: string,
  args: string[],
  cwd: string,
  env: Record<string, string>,
): ChildProcess {
  return spawn(binaryPath, args, {
    cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"],
    shell: false,
  });
}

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
 * Send `signal` (default `SIGTERM`) to a spawned CLI process.
 */
export function killProcess(
  proc: ChildProcess,
  signal: NodeJS.Signals = "SIGTERM",
): void {
  if (!proc.pid) return;
  try {
    proc.kill(signal);
  } catch {
    // Process may have already exited.
  }
}
