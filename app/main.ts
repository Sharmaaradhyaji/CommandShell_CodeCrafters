import { createInterface } from "readline";
import path from "node:path";

const rl = createInterface({
  input: process.stdin,
  output: process.stdout,
});

rl.setPrompt("$ ");
rl.prompt();

const shellBuiltins = ["type", "echo", "exit"];
const executables = ["ls", "cat", "grep", "node"];

const processShellCommand = (commandName: string, parts: string[]) => {
  switch (commandName) {
    case "type":
      if (shellBuiltins.includes(parts[1])) {
        console.log(`${parts[1]} is a shell builtin`);
      }
      else if (executables.includes(parts[1])) {
        console.log(`${parts[1]} is ${process.execPath}`);
      }
      else {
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