#!/usr/bin/env bun
/**
 * opencode-cli-v2-shim
 *
 * OpenDesign 0.25.x was written against OpenCode 1.18.x and invokes:
 *
 *   opencode run --format json --dir <cwd> --pure --title <title> ...
 *
 * OpenCode 2.x removed `--dir`, `--pure` and `--verbose`. This shim accepts
 * the v1 invocation contract and translates it to the v2 CLI:
 *
 *   --dir <path>                  -> child process working directory
 *   --pure                        -> ignored (no v2 equivalent)
 *   --verbose (models)            -> ignored (v2 `models` is already plain)
 *   --dangerously-skip-permissions -> --auto
 *   --variant <variant>           -> model#variant
 *
 * It is intentionally transparent: stdin/stdout/stderr and the exit code are
 * inherited from the real OpenCode executable, so MCP/tool traffic and JSON
 * event streaming continue to work unchanged.
 *
 * The real executable is resolved from OPENCODE_REAL_BIN, or from `opencode`
 * on PATH. Set OPENCODE_REAL_BIN if the real binary is not on PATH.
 */

import { spawn, spawnSync } from "node:child_process";
import path from "node:path";

const SHIM_NAME = "opencode-cli-v2-shim";
const argv = process.argv.slice(2);
const inheritedCwd = process.cwd();
const realBin = process.env.OPENCODE_REAL_BIN?.trim() || "opencode.exe";

// These are shim/OpenDesign control variables, not OpenCode variables. Do not
// leak OPENCODE_BIN into the real CLI: if OpenCode ever inspects it, it would
// point back at this shim.
const childEnv = { ...process.env };
delete childEnv.OPENCODE_BIN;
delete childEnv.OPENCODE_REAL_BIN;

function fail(message: string, code = 127): never {
  process.stderr.write(`[${SHIM_NAME}] ${message}\n`);
  process.exit(code);
}

function commandOf(args: string[]): string | null {
  for (const arg of args) {
    if (!arg.startsWith("-")) return arg;
  }
  return null;
}

function takeValue(args: string[], index: number): string | null {
  const current = args[index];
  const equals = current.indexOf("=");
  if (equals !== -1) return current.slice(equals + 1);
  const next = args[index + 1];
  return next && !next.startsWith("-") ? next : null;
}

function translateRun(args: string[]): { args: string[]; cwd: string } {
  const translated: string[] = [];
  let cwd = inheritedCwd;
  let variant: string | null = null;
  let modelValueIndex = -1;
  let autoRequested = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];

    if (arg === "--dir" || arg.startsWith("--dir=")) {
      const value = takeValue(args, i);
      if (value) cwd = path.resolve(inheritedCwd, value);
      if (arg === "--dir" && value) i += 1;
      continue;
    }

    if (arg === "--pure" || arg.startsWith("--pure=")) {
      continue;
    }

    if (arg === "--dangerously-skip-permissions" || arg.startsWith("--dangerously-skip-permissions=")) {
      if (!autoRequested) {
        translated.push("--auto");
        autoRequested = true;
      }
      continue;
    }

    if (arg === "--variant" || arg.startsWith("--variant=")) {
      variant = takeValue(args, i);
      if (arg === "--variant" && variant) i += 1;
      continue;
    }

    if (arg === "-m" || arg === "--model") {
      translated.push(arg);
      const value = takeValue(args, i);
      if (value) {
        translated.push(value);
        modelValueIndex = translated.length - 1;
        i += 1;
      }
      continue;
    }

    if (arg.startsWith("--model=") || arg.startsWith("-m=")) {
      const value = takeValue(args, i);
      translated.push(arg);
      if (value) modelValueIndex = translated.length - 1;
      continue;
    }

    if (arg === "--auto") autoRequested = true;
    translated.push(arg);
  }

  // OpenDesign runs the CLI as a non-interactive coding agent; OpenCode v2's
  // `--auto` replaces the old `--dangerously-skip-permissions` behavior.
  // Insert it after the `run` subcommand, not before it: OpenCode parses
  // `--auto` as a flag of the run command.
  if (!autoRequested) {
    const runIndex = translated.indexOf("run");
    if (runIndex === -1) translated.push("--auto");
    else translated.splice(runIndex + 1, 0, "--auto");
  }

  if (variant && modelValueIndex !== -1) {
    const model = translated[modelValueIndex];
    if (model && !model.includes("#")) {
      translated[modelValueIndex] = `${model}#${variant}`;
    }
  }

  return { args: translated, cwd };
}

function translateModels(args: string[]): string[] {
  return args.filter((arg) => arg !== "--verbose");
}

function runHelp(args: string[], cwd: string): never {
  const result = spawnSync(realBin, args, {
    cwd,
    env: childEnv,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });

  if (result.error) fail(result.error.message);
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);

  // OpenDesign probes `run --help` for this v1 capability flag. The shim
  // accepts it and maps it to `--auto`, so advertising it is accurate.
  if (!String(result.stdout ?? "").includes("--dangerously-skip-permissions")) {
    process.stdout.write(
      "  --dangerously-skip-permissions  Compatibility alias for --auto (OpenCode v2 shim)\n",
    );
  }

  process.exit(typeof result.status === "number" ? result.status : 0);
}

function main(): void {
  if (path.resolve(realBin).toLowerCase() === path.resolve(process.execPath).toLowerCase()) {
    fail("OPENCODE_REAL_BIN points back to the shim; refusing to recurse");
  }

  const command = commandOf(argv);

  if (command === "run" && (argv.includes("--help") || argv.includes("-h"))) {
    runHelp(argv, inheritedCwd);
  }

  let effectiveArgs = argv;
  let effectiveCwd = inheritedCwd;

  if (command === "run") {
    const run = translateRun(argv);
    effectiveArgs = run.args;
    effectiveCwd = run.cwd;
  } else if (command === "models") {
    effectiveArgs = translateModels(argv);
  }

  const child = spawn(realBin, effectiveArgs, {
    cwd: effectiveCwd,
    env: childEnv,
    stdio: "inherit",
    windowsHide: true,
  });

  child.on("error", (error) => fail(error.message));

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      if (!child.killed) child.kill(signal);
    });
  }

  child.on("exit", (code, signal) => {
    if (typeof code === "number") process.exit(code);
    process.exit(signal ? 1 : 1);
  });
}

main();
