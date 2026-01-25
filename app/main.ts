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

const executeExternalProgram = (commandName: string, parts: string[]) => {
  const executablePath = findExecutablePath(commandName);

  if (!executablePath) {
    console.log(`${commandName}: command not found`);
    rl.prompt();
    return;
  }

  const args = parts.slice(1);

  const child = spawn(executablePath, args, {
    stdio: "inherit",
    argv0: commandName,
  });

  child.on("error", (err) => {
    console.error(`Error executing ${commandName}:`, err.message);
  });
  
  child.on("close", (code) => {
    rl.prompt();
  });
};

const processShellCommand = (commandName: string, parts: string[]) => {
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
      executeExternalProgram(commandName, parts);
      break;
  }
};

rl.on("line", (line) => {
  const command = line.trim();
  const parts = command.split(/\s+/);
  const commandName = parts[0];
  
  processShellCommand(commandName, parts);
  
  // Only show prompt immediately for builtin commands
  if (shellBuiltins.includes(commandName)) {
    rl.prompt();
  }
});

// Start the shell with initial prompt
rl.prompt();

rl.on("close", () => {
  process.exit(0);
});