import { createInterface } from "readline";
import path from "node:path";
import { accessSync } from "node:fs";
import { constants } from "node:fs/promises";
import { spawn } from "node:child_process";
import readline from "readline";
import * as fs from "node:fs";
import { PassThrough } from "node:stream";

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
let lastHistoryIndexAppended = 0;
let lastTabLine = "";

const loadHistory = () => {
  const histfile = process.env.HISTFILE;
  if (histfile) {
    try {
      if (fs.existsSync(histfile)) {
        const content = fs.readFileSync(histfile, "utf-8");
        const lines = content.split("\n");
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed !== "") {
            commandHistory.push(trimmed);
          }
        }
        lastHistoryIndexAppended = commandHistory.length;
      }
    } catch (err) { }
  }
};

const saveHistoryToPath = (filePath: string) => {
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const historyText = commandHistory.join("\n") + "\n";
    fs.writeFileSync(filePath, historyText);
    lastHistoryIndexAppended = commandHistory.length;
  } catch (error) {
    throw error;
  }
};

loadHistory();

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
  let prefixToMatch = lastWord;

  try {
    if (lastWord.includes("/")) {
      const lastSlashIndex = lastWord.lastIndexOf("/");
      const dirPart = lastWord.substring(0, lastSlashIndex + 1);
      prefixToMatch = lastWord.substring(lastSlashIndex + 1);
      const searchDir = dirPart === "" ? "./" : dirPart;

      if (fs.existsSync(searchDir) && fs.lstatSync(searchDir).isDirectory()) {
        const entries = fs.readdirSync(searchDir);
        completions = entries.map((e) => dirPart + e);
      }
    } else if (isCommand) {
      const pathDirs = (process.env.PATH || "").split(path.delimiter);
      const executables = pathDirs.flatMap((dir) => {
        try {
          return fs.readdirSync(dir).filter((f: string) => {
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
      completions = fs.readdirSync(process.cwd());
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
    const hit = hits[0];
    try {
      const isDir = fs.lstatSync(hit).isDirectory();
      if (isDir) {
        return [[hit + "/"], lastWord];
      }
    } catch {
      // Fallback for PATH executables or errors
    }
    return [[hit + " "], lastWord];
  }

  const lcp = getLongestCommonPrefix(hits);
  if (lcp.length > lastWord.length) {
    lastTabLine = "";
    return [[lcp], lastWord];
  }

  if (line === lastTabLine) {
    const formattedHits = hits.map((hit) => {
      try {
        if (fs.lstatSync(hit).isDirectory()) {
          return path.basename(hit) + "/";
        }
      } catch {
        // Fallback for errors
      }
      return path.basename(hit);
    });
    formattedHits.sort();
    
    process.stdout.write("\r\n" + formattedHits.join("  ") + "\r\n");
    lastTabLine = "";
    rl.prompt(true); // redraw prompt and current line
  } else {
    process.stdout.write("\x07");
    lastTabLine = line;
  }

  return [[], lastWord];
};

type Redirection = {
  file: string;
  append: boolean;
};

const parseCommandArguments = (input: string): { args: string[]; stdout: Redirection | null; stderr: Redirection | null } => {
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

  let stdout: Redirection | null = null;
  let stderr: Redirection | null = null;
  const filteredArgs: string[] = [];

  for (let j = 0; j < result.length; j++) {
    const part = result[j];
    if ((part === ">" || part === "1>") && j + 1 < result.length) {
      stdout = { file: result[j + 1], append: false };
      j++;
      continue;
    }
    if ((part === ">>" || part === "1>>") && j + 1 < result.length) {
      stdout = { file: result[j + 1], append: true };
      j++;
      continue;
    }
    if (part === "2>" && j + 1 < result.length) {
      stderr = { file: result[j + 1], append: false };
      j++;
      continue;
    }
    if (part === "2>>" && j + 1 < result.length) {
      stderr = { file: result[j + 1], append: true };
      j++;
      continue;
    }
    filteredArgs.push(part);
  }

  return { args: filteredArgs, stdout, stderr };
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

const splitByPipe = (line: string): string[] => {
  const segments: string[] = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;
  let i = 0;

  while (i < line.length) {
    const char = line[i];

    if (char === "\\" && i + 1 < line.length && !inSingle) {
      current += char + line[i + 1];
      i += 2;
      continue;
    }

    if (char === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (char === '"' && !inSingle) {
      inDouble = !inDouble;
    }

    if (char === "|" && !inSingle && !inDouble) {
      segments.push(current.trim());
      current = "";
    } else {
      current += char;
    }
    i++;
  }

  if (current.length > 0) {
    segments.push(current.trim());
  }

  return segments;
};
const executePipeline = (segments: string[]) => {
  const parsedCommands = segments.map(s => parseCommandArguments(s));
  const processes: (any | null)[] = [];
  const pipes: PassThrough[] = segments.slice(0, -1).map(() => new PassThrough());

  for (let i = 0; i < parsedCommands.length; i++) {
    const { args, stdout, stderr } = parsedCommands[i];
    const commandName = args[0];
    const isBuiltin = shellBuiltins.includes(commandName);

    if (isBuiltin) {
      const outStream = i < parsedCommands.length - 1 ? pipes[i] : undefined;
      // console.error(`Builtin ${commandName}: outStream provided? ${!!outStream}`);
      
      processShellCommand(commandName, args, stdout, stderr, {
        outputStream: outStream,
        skipPrompt: true
      });

      if (outStream) {
        outStream.end();
      }

      processes.push(null);
    } else {
      const execPath = findExecutablePath(commandName);
      if (!execPath) {
        console.error(`${commandName}: command not found`);
        rl.prompt();
        return;
      }

      let stdio: any = ["pipe", "pipe", "inherit"];
      if (i === 0) stdio[0] = "ignore";
      if (i === parsedCommands.length - 1) {
        stdio[1] = "inherit";
        if (stdout) {
          const dir = path.dirname(stdout.file);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          const stdoutFd = fs.openSync(stdout.file, stdout.append ? "a" : "w");
          stdio[1] = stdoutFd;
        }
      }

      if (stderr) {
        const dir = path.dirname(stderr.file);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const stderrFd = fs.openSync(stderr.file, stderr.append ? "a" : "w");
        stdio[2] = stderrFd;
      }

      const cp = spawn(execPath, args.slice(1), { stdio });
      processes.push(cp);

      if (i > 0 && cp.stdin) {
        pipes[i - 1].pipe(cp.stdin);
      }
      if (i < parsedCommands.length - 1 && cp.stdout) {
        cp.stdout.pipe(pipes[i]);
      }

      cp.on("error", (err) => {
        console.error(`${commandName}: ${err.message}`);
      });
    }
  }

  // Handle closing pipes and prompt
  const lastProc = processes[processes.length - 1];
  if (lastProc) {
    lastProc.on("close", () => rl.prompt());
  } else {
    rl.prompt();
  }
};

const executablePath = (commandName: string, args: string[], stdout: Redirection | null, stderr: Redirection | null) => {
  const executablePath = findExecutablePath(commandName);

  if (!executablePath) {
    console.log(`${commandName}: command not found`);
    rl.prompt();
    return;
  }

  let stdio: any = ["inherit", "inherit", "inherit"];
  let stdoutFd: number | null = null;
  let stderrFd: number | null = null;

  const fs = require("node:fs");

  if (stdout) {
    const dir = path.dirname(stdout.file);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    stdoutFd = fs.openSync(stdout.file, stdout.append ? "a" : "w");
    stdio[1] = stdoutFd;
  }

  if (stderr) {
    const dir = path.dirname(stderr.file);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    stderrFd = fs.openSync(stderr.file, stderr.append ? "a" : "w");
    stdio[2] = stderrFd;
  }

  const child = spawn(executablePath, args, {
    stdio: stdio,
    argv0: commandName,
  });

  child.on("exit", (code: number | null) => {
    if (stdoutFd !== null) fs.closeSync(stdoutFd);
    if (stderrFd !== null) fs.closeSync(stderrFd);
    rl.prompt();
  });

  child.on("error", (err: Error) => {
    if (stdoutFd !== null) fs.closeSync(stdoutFd);
    if (stderrFd !== null) fs.closeSync(stderrFd);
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

const processShellCommand = (
  commandName: string,
  parts: string[],
  stdout: Redirection | null,
  stderr: Redirection | null,
  options: {
    outputStream?: NodeJS.WritableStream;
    errorStream?: NodeJS.WritableStream;
    skipPrompt?: boolean;
  } = {}
) => {
  const fs = require("node:fs");

  const ensureRedirection = (redirection: Redirection | null) => {
    if (!redirection) return;
    const dir = path.dirname(redirection.file);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!redirection.append) {
      fs.writeFileSync(redirection.file, "");
    } else if (!fs.existsSync(redirection.file)) {
      fs.writeFileSync(redirection.file, "");
    }
  };

  ensureRedirection(stdout);
  ensureRedirection(stderr);

  const writeOutput = (text: string) => {
    // process.stderr.write(`DEBUG: writeOutput("${text}"), stdout=${!!stdout}, outputStream=${!!options.outputStream}\n`);
    if (stdout) {
      fs.appendFileSync(stdout.file, text + "\n");
    } else if (options.outputStream) {
      options.outputStream.write(text + "\n");
    } else {
      process.stdout.write(text + "\n");
    }
  };

  const writeError = (text: string) => {
    if (stderr) {
      fs.appendFileSync(stderr.file, text + "\n");
    } else if (options.errorStream) {
      options.errorStream.write(text + "\n");
    } else {
      process.stderr.write(text + "\n");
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
      if (!options.skipPrompt) rl.prompt();
      break;
    case "echo":
      writeOutput(parts.slice(1).join(" "));
      if (!options.skipPrompt) rl.prompt();
      break;
    case "pwd":
      writeOutput(process.cwd());
      if (!options.skipPrompt) rl.prompt();
      break;
    case "cd":
      const targetDir = parts[1] || process.env.HOME || "/";
      if (targetDir === "~") {
        process.chdir(process.env.HOME || "/");
        if (!options.skipPrompt) rl.prompt();
        return;
      }
      try {
        process.chdir(targetDir);
      } catch (err) {
        writeError(`${targetDir}: No such file or directory`);
      }
      if (!options.skipPrompt) rl.prompt();
      break;
    case "exit":
      if (process.env.HISTFILE) {
        try {
          saveHistoryToPath(process.env.HISTFILE);
        } catch (err) { }
      }
      rl.close();
      break;
    case "history":
      if (parts[1] === "-r" && parts[2]) {
        const filePath = parts[2];
        try {
          const content = fs.readFileSync(filePath, "utf-8");
          const lines = content.split("\n");
          for (const line of lines) {
            const trimmedLine = line.trim();
            if (trimmedLine !== "") {
              commandHistory.push(trimmedLine);
            }
          }
        } catch (err) {
          writeError(`history: ${filePath}: No such file or directory`);
        }
      } else if (parts[1] === "-w" && parts[2]) {
        const filePath = parts[2];
        try {
          saveHistoryToPath(filePath);
        } catch (error) {
          writeError(`history: ${filePath}: No such file or directory`);
        }
      } else if (parts[1] === "-a" && parts[2]) {
        const filePath = parts[2];
        try {
          const dir = path.dirname(filePath);
          if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
          }
          const newEntries = commandHistory.slice(lastHistoryIndexAppended);
          if (newEntries.length > 0) {
            const historyText = newEntries.join("\n") + "\n";
            fs.appendFileSync(filePath, historyText);
            lastHistoryIndexAppended = commandHistory.length;
          }
        } catch (error) {
          writeError(`history: ${filePath}: No such file or directory`);
        }
      } else {
        const count = parseInt(parts[1]) || 10;
        const startIndex = Math.max(commandHistory.length - count, 0);
        const historySlice = commandHistory.slice(startIndex);
        const historyLines = historySlice.map((cmd, index) => {
          const num = (startIndex + index + 1).toString().padStart(5, " ");
          return `${num}  ${cmd}`;
        });
        
        writeOutput(historyLines.join("\n"));
      }
      if (!options.skipPrompt) rl.prompt();
      break;
    default:
      executablePath(commandName, parts.slice(1), stdout, stderr);
      break;
  }
};

rl.on("line", (line) => {
  const command = line.trim();
  if (command === "") {
    rl.prompt();
    return;
  }

  commandHistory.push(command);
  historyIndex = -1;
  lastTabLine = "";

  const segments = splitByPipe(command);

  if (segments.length > 1) {
    executePipeline(segments);
  } else {
    const { args, stdout, stderr } = parseCommandArguments(command);
    if (args.length > 0) {
      processShellCommand(args[0], args, stdout, stderr);
    } else {
      rl.prompt();
    }
  }
});

rl.on("close", () => {
  process.exit(0);
});