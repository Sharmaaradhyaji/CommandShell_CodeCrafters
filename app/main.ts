import { createInterface } from "readline";
import path from "node:path";
import { accessSync } from "node:fs";
import { constants } from "node:fs/promises";
import { spawn } from "node:child_process";
import readline from "readline";

const rl = createInterface({
  input: process.stdin,
  output: process.stdout,
  completer: (line: string) => {
    return handleCompletion(line);
  }
});

readline.emitKeypressEvents(process.stdin);
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
}

rl.setPrompt("$ ");
rl.prompt();

const shellBuiltins = ["type", "echo", "exit", "pwd", "history", "cd"];
let commandHistory: string[] = [];
let lastTabLine = "";

const getLongestCommonPrefix = (strs: string[]): string => {
  if (strs.length === 0) return "";
  let prefix = strs[0];
  for (let i = 1; i < strs.length; i++) {
    while (strs[i].indexOf(prefix) !== 0) {
      prefix = prefix.substring(0, prefix.length - 1);
      if (prefix === "") return "";
    }
  }
  return prefix;
};

const handleCompletion = (line: string): [string[], string] => {
  const words = line.split(" ");
  const lastWord = words[words.length - 1];
  const isCommand = words.length === 1;

  let completions: string[] = [];

  try {
    if (isCommand) {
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

  let hits = completions.filter((c: string) => c.startsWith(lastWord));
  hits = [...new Set(hits)].sort();

  if (hits.length === 0) {
    process.stdout.write("\x07");
    lastTabLine = "";
    return [[], lastWord];
  }

  if (hits.length === 1) {
    lastTabLine = "";
    return [[hits[0] + " "], lastWord];
  }

  const lcp = getLongestCommonPrefix(hits);
  if (lcp.length > lastWord.length) {
    lastTabLine = "";
    return [[lcp], lastWord];
  }

  if (line === lastTabLine) {
    process.stdout.write("\r\n" + hits.join("  ") + "\r\n");
    rl.prompt();
    lastTabLine = "";
  } else {
    process.stdout.write("\x07");
    lastTabLine = line;
  }

  return [[], lastWord];
};

const parseCommandArguments = (input: string): { args: string[]; outputFile: string | null } => {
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

  let outputFile: string | null = null;
  const filteredArgs: string[] = [];
  for (let j = 0; j < result.length; j++) {
    if ((result[j] === ">" || result[j] === "1>") && j + 1 < result.length) {
      outputFile = result[j + 1];
      j++; // skip filename
      continue;
    }
    filteredArgs.push(result[j]);
  }

  return { args: filteredArgs, outputFile };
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

const executablePath = (commandName: string, args: string[], outputFile: string | null) => {
  const executablePath = findExecutablePath(commandName);

  if (!executablePath) {
    console.log(`${commandName}: command not found`);
    rl.prompt();
    return;
  }

  let stdio: any = ["inherit", "pipe", "inherit"];
  let outStream: any = null;

  if (outputFile) {
    const fs = require("node:fs");
    // Ensure parent directory exists
    const dir = path.dirname(outputFile);
    if (!require("node:fs").existsSync(dir)) {
      require("node:fs").mkdirSync(dir, { recursive: true });
    }
    outStream = fs.createWriteStream(outputFile);
  } else {
    stdio[1] = "inherit";
  }

  const child = spawn(executablePath, args, {
    stdio: stdio,
    argv0: commandName,
  });

  if (outStream && child.stdout) {
    child.stdout.pipe(outStream);
    child.stdout.on("error", (err) => {
      // Handle broken pipe or other stream errors
    });
    outStream.on("error", (err) => {
      // Handle write stream errors
    });
  }

  child.on("exit", (code) => {
    if (outStream) {
      outStream.end();
      outStream = null;
    }
    rl.prompt();
  });

  child.on("error", (err) => {
    if (outStream) {
      outStream.end();
      outStream = null;
    }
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

const processShellCommand = (commandName: string, parts: string[], outputFile: string | null) => {
  const writeOutput = (text: string) => {
    if (outputFile) {
      const fs = require("node:fs");
      const dir = path.dirname(outputFile);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(outputFile, text + "\n");
    } else {
      console.log(text);
    }
  };

  switch (commandName) {
    case "type":
      if (shellBuiltins.includes(parts[1])) {
        writeOutput(`${parts[1]} is a shell builtin`);
      } else if (findExecutablePath(parts[1])) {
        writeOutput(`${parts[1]} is ${findExecutablePath(parts[1])}`);
      } else {
        writeOutput(`${parts[1]}: not found`);
      }
      rl.prompt();
      break;
    case "echo":
      writeOutput(parts.slice(1).join(" "));
      rl.prompt();
      break;
    case "pwd":
      writeOutput(process.cwd());
      rl.prompt();
      break;
    case "cd":
      processTargetDirectory(parts[1]);
      rl.prompt();
      break;
    case "exit":
      rl.close();
      break;
    case "history":
      // For history, let's keep it to console for now as writeOutput might overwrite if called in a loop
      // But historySlice.forEach calls console.log multiple times.
      // If we want to support redirection for history, we should buffer it.
      const count = parseInt(parts[1]) || 10;
      const startIndex = Math.max(commandHistory.length - count, 0);
      const historySlice = commandHistory.slice(startIndex);
      const historyText = historySlice.map((cmd, index) => `${startIndex + index + 1}  ${cmd}`).join("\n");
      writeOutput(historyText);
      rl.prompt();
      break;
    default:
      executablePath(commandName, parts.slice(1), outputFile);
      break;
  }
};

rl.on("line", (line) => {
  const command = line.trim();
  if (command === "") {
    rl.prompt();
    return;
  }
  const { args, outputFile } = parseCommandArguments(command);
  commandHistory.push(command);
  historyIndex = -1;
  lastTabLine = "";
  if (args.length > 0) {
    processShellCommand(args[0], args, outputFile);
  } else {
    rl.prompt();
  }
});

rl.on("close", () => {
  process.exit(0);
});