/* global process, console, URL */
/* eslint-disable no-console */
// Starts the Python AI service with whichever Python command this computer has.
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const commands = process.platform === 'win32' ? ['py', 'python'] : ['python3', 'python'];
const python = commands.find((cmd) => spawnSync(cmd, ['--version']).status === 0);
if (!python) {
  console.error('Python 3.10 or newer was not found. Install it and open a new terminal.');
  process.exit(1);
}

const args = ['-m', 'uvicorn', 'app.main:app', '--reload', '--port', '8000'];
spawn(python, [...args, '--env-file', '../../.env'], {
  cwd: fileURLToPath(new URL('../apps/ai', import.meta.url)),
  stdio: 'inherit',
}).on('exit', (code) => process.exit(code ?? 0));
