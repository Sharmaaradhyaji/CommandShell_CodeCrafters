import { createInterface } from "readline";

const rl = createInterface({
  input: process.stdin,
  output: process.stdout,
});

rl.setPrompt("$ ");
rl.prompt();

const processShellCommand = (commandName: string, parts: string[]) => {
  switch (commandName) {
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