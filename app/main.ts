import { createInterface } from "readline";
import path from "node:path";
import { accessSync } from "node:fs";
import { constants } from "node:fs/promises";
import { exec } from "node:child_process";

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
  const fullCommand = `${executablePath} ${args.join(" ")}`;

  return new Promise<void>((resolve, reject) => {
    exec(fullCommand, (error, stdout, stderr) => {
      if (stdout) process.stdout.write(stdout);
      if (stderr) process.stderr.write(stderr);
      if (error) {
        console.error(`Error executing ${commandName}:`, error.message);
        reject(error);
      } else {
        resolve();
      }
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