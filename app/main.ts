import { createInterface } from "readline";
import path from "node:path";
import { accessSync } from "node:fs";
import { constants } from "node:fs/promises";
import { spawn } from "node:child_process";
import readline from "readline";

const rl = createInterface({
  input: process.stdin,
  output: process.stdout,
  completer: (line: string, callback: (err: any, result: [string[], string]) => void) => {
    const [completions, partial] = handleCompletion(line);
    
    // If single completion, add space after it's completed
    if (completions.length === 1 && completions[0] !== line) {
      // Use setImmediate to add space after completion is applied
      setImmediate(() => {
        rl.write(" ");
      });
    }
    
    callback(null, [completions, partial]);
  },
});

readline.emitKeypressEvents(process.stdin);
process.stdin.setRawMode(true);

rl.setPrompt("$ ");
rl.prompt();

const shellBuiltins = ["type", "echo", "exit", "pwd", "history", "cd"];
let commandHistory: string[] = [];

const handleCompletion = (line: string): [string[], string] => {
  const trimmed = line.trim();
  const words = trimmed.split(/\s+/);
  const lastWord = words[words.length - 1];

  let completions: string[] = [];

  try {
    if (words.length === 1) {
      const pathDirs = (process.env.PATH || "").split(path.delimiter);

      const executables = pathDirs.flatMap((dir) => {
        try {
          return require("fs")
            .readdirSync(dir)
            .filter((f: string) => {
              try {
                accessSync(path.join(dir, f), constants.X_OK);
                return true;
              } catch {
                return false;
              }
            });
        } catch {
          return [];
        }
      });

      completions = [...shellBuiltins, ...executables];
    } else {
      completions = require("fs").readdirSync(process.cwd());
    }
  } catch {
    completions = [];
  }

  const hits = completions.filter((c) => c.startsWith(lastWord));

  // No matches - ring bell and don't modify input
  if (hits.length === 0) {
    process.stdout.write("\x07");
    return [[], line];
  }

  // Calculate the prefix (everything before the last word)
  const prefix = line.slice(0, line.length - lastWord.length);

  // Single match - complete it with a trailing space
  if (hits.length === 1) {
    const completed = prefix + hits[0];
    // Return the completion without space in the array,
    // but we'll add the space programmatically after
    return [[completed], line];
  }

  // Multiple matches - return all possible completions with prefix
  const fullCompletions = hits.map(hit => prefix + hit);
  return [fullCompletions, line];
};

const parseCommandArguments = (input: string): string[] => {
  const result: string[] = [];
  let current = "";
  let i = 0;
  let inSingle = false;
  let inDouble = false;

  while (i < input.length) {
    const char = input[i];

    if (char === "\\" && i + 1 < input.length) {
      const next = input[i + 1];

      if (inSingle) {
        current += "\\";
        i++;
        continue;
      }

      if (inDouble) {
        if (next === '"' || next === "\\" || next === "$") {
          current += next;
          i += 2;
          continue;
        }
        current += "\\";
        i++;
        continue;
      }

      current += next;
      i += 2;
      continue;
    }

    if (char === "'" && !inDouble) {
      inSingle = !inSingle;
      i++;
      continue;
    }

    if (char === '"' && !inSingle) {
      inDouble = !inDouble;
      i++;
      continue;
    }

    if (char === " " && !inSingle && !inDouble) {
      if (current.length > 0) {
        result.push(current);
        current = "";
      }
      i++;
      continue;
    }

    current += char;
    i++;
  }

  if (current.length > 0) {
    result.push(current);
  }

  return result;
};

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

const executablePath = (commandName: string, parts: string[]) => {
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

  child.on("exit", (code) => {
    rl.prompt();
  });

  child.on("error", (err) => {
    rl.prompt();
  });
};

const processTargetDirectory = (targetDir: string) => {
  const directory = targetDir || process.env.HOME || "/";
  if (directory === "~") {
    process.chdir(process.env.HOME || "/");
    rl.prompt();
    return;
  }
  try {
    process.chdir(targetDir);
  } catch (err) {
    console.log(`${targetDir}: No such file or directory`);
  }
};

const getHistory = (parts: string[]) => {
  const count = parseInt(parts[1]) || 10;

  const startIndex = Math.max(commandHistory.length - count, 0);
  const historySlice = commandHistory.slice(startIndex);

  historySlice.forEach((cmd, index) => {
    console.log(`${startIndex + index + 1}  ${cmd}`);
  });
};

const processCatCommand = (parts: string[]) => {
  const files = parts.slice(1);
  if (files.length === 0) {
    console.log("");
    return;
  }

  for (const file of files) {
    try {
      const data = require("fs").readFileSync(file, "utf-8");
      process.stdout.write(data);
    } catch (err) {
      console.log(`cat: ${file}: No such file or directory`);
    }
  }
};

let historyIndex = -1;

const setupHistoryNavigation = () => {
  process.stdin.on("keypress", (_, key) => {
    if (!key) return;

    if (key.name === "up") {
      if (commandHistory.length === 0) return;

      if (historyIndex === -1) {
        historyIndex = commandHistory.length - 1;
      } else if (historyIndex > 0) {
        historyIndex--;
      }

      rl.write(null, { ctrl: true, name: "u" });
      rl.write(commandHistory[historyIndex]);
    }

    if (key.name === "down") {
      if (historyIndex === -1) return;

      historyIndex++;

      if (historyIndex >= commandHistory.length) {
        historyIndex = -1;
        rl.write(null, { ctrl: true, name: "u" });
        return;
      }

      rl.write(null, { ctrl: true, name: "u" });
      rl.write(commandHistory[historyIndex]);
    }
  });
};
setupHistoryNavigation();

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
      rl.prompt();
      break;
    case "echo":
      console.log(parts.slice(1).join(" "));
      rl.prompt();
      break;
    case "pwd":
      console.log(process.cwd());
      rl.prompt();
      break;
    case "cd":
      processTargetDirectory(parts[1]);
      rl.prompt();
      break;
    case "cat":
      processCatCommand(parts);
      rl.prompt();
      break;
    case "exit":
      rl.close();
      break;
    case "history":
      getHistory(parts);
      rl.prompt();
      break;
    default:
      executablePath(commandName, parts);
      break;
  }
};

rl.on("line", (line) => {
  const command = line.trim();
  const parts = parseCommandArguments(command);
  commandHistory.push(command);
  historyIndex = -1;
  processShellCommand(parts[0], parts);
});

rl.on("close", () => {
  process.exit(0);
});