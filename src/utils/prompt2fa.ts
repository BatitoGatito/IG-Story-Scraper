import readline from "node:readline";

export function prompt2FACode(
  username: string,
  timeoutMs = 120_000
): Promise<string> {
  return new Promise((resolve, reject) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    const timer = setTimeout(() => {
      rl.close();
      reject(new Error(`2FA prompt timed out for ${username}`));
    }, timeoutMs);

    (rl as any)._writeToOutput = function _writeToOutput() {};

    rl.question(`Enter 2FA code for ${username}: `, (answer) => {
      clearTimeout(timer);
      rl.close();

      const code = answer.trim();
      if (!code) {
        reject(new Error("Empty 2FA code"));
        return;
      }

      resolve(code);
    });
  });
}
