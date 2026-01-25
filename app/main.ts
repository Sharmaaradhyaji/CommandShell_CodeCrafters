import { createInterface } from "readline";
import path from "node:path";
import { accessSync } from "node:fs";
import { constants } from "node:fs/promises";
import { spawn } from "node:child_process";

const rl = createInterface({
  input: process.stdin,
  output: process.stdout,
});

rl.setPrompt("$ ");

// Start the REPL
rl.prompt();

const shellBuiltins = ["type", "echo", "exit"];

const findExecutablePath = (command: string): string | null => {
  const pathVar = process.env.PATH || "";
  const paths = pathVar.split(path.delimiter).filter(Boolean);

  for (const dir of paths) {
    const filePath = path.join(dir, command);
    try {
      accessSync(filePath, constants.X_OK);
      return filePath;
    } catch {
      continue;
    }
  }
  return null;
};

const executablePath = async (commandName: string, parts: string[]) => {
  const executablePath = findExecutablePath(commandName);

  if (!executablePath) {
    console.log(`${commandName}: command not found`);
    return;
  }

  const args = parts.slice(1);

  return new Promise<void>((resolve, reject) => {
    const child = spawn(executablePath, args, {
      stdio: "pipe",
    });

    child.stdout?.on("data", (data) => {
      process.stdout.write(data);
    });

    child.stderr?.on("data", (data) => {
      process.stderr.write(data);
    });

    child.stdin?.on("error", () => {
      // Ignore broken pipe errors
    });

    child.on("exit", () => {
      resolve();
    });

    child.on("error", (err) => {
      console.error(`Error executing ${commandName}:`, err.message);
      reject(err);
    });
  });
};

const processShellCommand = async (commandName: string, parts: string[]) => {
  switch (commandName) {
    case "type":
      if (shellBuiltins.includes(parts[1])) {
        console.log(`${parts[1]} is a shell builtin`);
      } else if (findExecutablePath(parts[1])) {
        console.log(`${parts[1]} is ${findExecutablePath(parts[1])}`);
      } else {
        console.log(`${parts[1]}: not found`);
      }
      break;
    case "echo":
      const command = parts.slice(1).join(" ");
      console.log(`${command}`);
      break;
    case "exit":
      rl.close();
      break;
    default:
      await executablePath(commandName, parts);
      break;
  }
};

rl.on("line", async (line) => {
  const command = line.trim();
  const parts = command.split(/\s+/);
  await processShellCommand(parts[0], parts);
  rl.prompt();
});

rl.on("close", () => {
  process.exit(0);
});