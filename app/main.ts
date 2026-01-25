import { createInterface } from "readline";

const rl = createInterface({
  input: process.stdin,
  output: process.stdout,
});

rl.setPrompt("$ ");
rl.prompt();

const processShellCommand = (command: string) => {
  const parts = command.split(" ");
  const cmd = parts[0];
  
  switch (cmd) {
    case "echo":
      if (parts.length > 1) {
        console.log(parts.slice(1).join(" "));
      } else {
        console.log("");
      }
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
  processShellCommand(command);
  rl.prompt();
})

rl.on("close", () => {
  process.exit(0);
});