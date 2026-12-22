import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const isWindows = process.platform === 'win32';
const npmCmd = isWindows ? 'npm.cmd' : 'npm';

function runProcess(name, args, color) {
  const child = spawn(npmCmd, args, {
    cwd: rootDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
    shell: isWindows,
  });

  const prefix = `\x1b[${color}m[${name}]\x1b[0m `;
  child.stdout.on('data', (chunk) => {
    for (const line of chunk.toString().split(/\r?\n/)) {
      if (line.trim()) process.stdout.write(`${prefix}${line}\n`);
    }
  });
  child.stderr.on('data', (chunk) => {
    for (const line of chunk.toString().split(/\r?\n/)) {
      if (line.trim()) process.stderr.write(`${prefix}${line}\n`);
    }
  });
  child.on('exit', (code) => {
    process.stdout.write(`${prefix}exited with code ${code ?? 0}\n`);
  });
  return child;
}

console.log('\x1b[36mStarting OMNIA AI (Backend :3001 + Frontend :5173)...\x1b[0m');
const server = runProcess('server', ['--prefix', 'server', 'run', 'dev'], '35');
const client = runProcess('client', ['--prefix', 'client', 'run', 'dev'], '36');

function shutdown() {
  console.log('\nStopping OMNIA AI...');
  server.kill();
  client.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
