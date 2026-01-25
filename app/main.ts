import { createInterface } from "readline";

const rl = createInterface({
  input: process.stdin,
  output: process.stdout,
});

rl.setPrompt("$ ");
rl.prompt();

const processShellCommand = (commandName: string, command: string) => {
  switch (commandName) {
    case "echo":
      const parts = command.split(/\s+/);
      const args = parts.slice(1).join(' ');
      console.log(args);
      break;
    case "exit":
      rl.close();
      break;
    default:
      console.log(`${command}: command not found`);
  }
}

rl.on("line", (line) => {
  const command = line.trim();  
  const parts = command.split(/\s+/);
  processShellCommand(parts[0], command);
  rl.prompt();
})

rl.on("close", () => {
  process.exit(0);
});