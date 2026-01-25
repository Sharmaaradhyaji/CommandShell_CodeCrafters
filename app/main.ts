import { createInterface } from "readline";
import path from "node:path";
import { constants, accessSync } from "node:fs";

const rl = createInterface({
  input: process.stdin,
  output: process.stdout,
});

rl.setPrompt("$ ");
rl.prompt();

const shellBuiltins = ["type", "echo", "exit"];

const processShellCommand = (commandName: string, parts: string[]) => {
  switch (commandName) {
    case "type":
      if (shellBuiltins.includes(parts[1])) {
        console.log(`${parts[1]} is a shell builtin`);
      }
      else {
        const pathEnv = process.env.PATH || "";
        const pathDirs = pathEnv.split(path.delimiter);
        let found = false;
        
        for (const dir of pathDirs) {
          const fullPath = path.join(dir, parts[1]);
          try {
            accessSync(fullPath, constants.X_OK);
            console.log(`${parts[1]} is ${fullPath}`);
            found = true;
            break;
          } catch (err) {
            // File doesn't exist or no execute permission, continue searching
          }
        }
        
        if (!found) {
          console.log(`${parts[1]}: not found`);
        }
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
      console.log(`${parts.join(" ")}: command not found`);
  }
}

rl.on("line", (line) => {
  const command = line.trim();  
  const parts = command.split(/\s+/);
  processShellCommand(parts[0], parts);
  rl.prompt();
})

rl.on("close", () => {
  process.exit(0);
});