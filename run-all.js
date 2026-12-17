const { spawn, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const rootDir = __dirname;
const isWin = process.platform === 'win32';
const mode = process.argv.includes('--prod') ? 'start' : 'dev';

function resolvePythonBin() {
  const winVenv = path.join(rootDir, 'ml-model', '.venv', 'Scripts', 'python.exe');
  const nixVenv = path.join(rootDir, 'ml-model', '.venv', 'bin', 'python');
  if (fs.existsSync(winVenv)) return winVenv;
  if (fs.existsSync(nixVenv)) return nixVenv;
  return isWin ? 'python' : 'python3';
}

const npmCmd = isWin ? 'npm.cmd' : 'npm';
const pythonBin = resolvePythonBin();

const services = [
  {
    name: 'ML',
    color: '\x1b[35m',
    cmd: pythonBin,
    args: ['app.py'],
    cwd: path.join(rootDir, 'ml-model'),
  },
  {
    name: 'BACKEND',
    color: '\x1b[36m',
    cmd: npmCmd,
    args: ['run', mode === 'start' ? 'start' : 'dev'],
    cwd: path.join(rootDir, 'backend'),
  },
  {
    name: 'FRONTEND',
    color: '\x1b[32m',
    cmd: npmCmd,
    args: ['run', mode === 'start' ? 'preview' : 'dev'],
    cwd: path.join(rootDir, 'frontend'),
  },
];

const reset = '\x1b[0m';
const children = [];
let shuttingDown = false;

function prefixStream(stream, label, color) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        console.log(`${color}[${label}]${reset} ${line}`);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      console.log(`${color}[${label}]${reset} ${buffer}`);
    }
  });
}

function killTree(pid) {
  if (!pid) return;
  try {
    if (isWin) {
      execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' });
    } else {
      process.kill(-pid, 'SIGTERM');
    }
  } catch {
    // Process already exited
  }
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\nStopping all services...');
  for (const child of children) {
    killTree(child.pid);
  }
  process.exit(exitCode);
}

console.log(`Starting NewsVerify AI (${mode} mode)...`);
console.log('  - ML Service: http://127.0.0.1:8000');
console.log('  - Backend:    http://localhost:5000');
console.log('  - Frontend:   http://localhost:5173\n');

for (const svc of services) {
  const child = spawn(svc.cmd, svc.args, {
    cwd: svc.cwd,
    shell: isWin && svc.cmd.endsWith('.cmd'),
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: !isWin,
  });

  children.push(child);
  prefixStream(child.stdout, svc.name, svc.color);
  prefixStream(child.stderr, svc.name, svc.color);

  child.on('error', (err) => {
    console.error(`${svc.color}[${svc.name}]${reset} Failed to start: ${err.message}`);
  });

  child.on('exit', (code) => {
    if (!shuttingDown) {
      console.log(`${svc.color}[${svc.name}]${reset} Exited with code ${code}`);
    }
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
