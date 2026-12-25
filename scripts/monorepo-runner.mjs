import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';

const rootDir = resolve(import.meta.dirname, '..');
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';
const npxCmd = isWin ? 'npx.cmd' : 'npx';

function resolveServerPython() {
  const candidates = isWin
    ? [join(rootDir, 'server', '.venv', 'Scripts', 'python.exe')]
    : [join(rootDir, 'server', '.venv', 'bin', 'python')];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return 'python';
}

function runStep(label, command, args, cwd) {
  console.log(`\n==> [${label}] ${command} ${args.join(' ')} (cwd: ${cwd})`);
  const isWinCmdScript = isWin && (command.endsWith('.cmd') || command.endsWith('.bat'));
  const execCmd = isWinCmdScript ? 'cmd.exe' : command;
  const execArgs = isWinCmdScript ? ['/d', '/s', '/c', `${command} ${args.join(' ')}`] : args;
  const result = spawnSync(execCmd, execArgs, {
    cwd,
    stdio: 'inherit',
  });
  if (result.error) {
    console.error(`Failed to execute [${label}]:`, result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`[${label}] exited with status ${result.status}`);
    process.exit(result.status ?? 1);
  }
}

const mode = process.argv[2] ?? 'test';
const contractsDir = join(rootDir, 'contracts');
const serverDir = join(rootDir, 'server');
const clientDir = join(rootDir, 'client');
const py = resolveServerPython();

switch (mode) {
  case 'test':
    runStep('Contracts: Hardhat Test', npxCmd, ['hardhat', 'test'], contractsDir);
    runStep('Server: Pytest', py, ['-m', 'pytest'], serverDir);
    runStep('Client: Vitest', npmCmd, ['run', 'test'], clientDir);
    break;

  case 'lint':
    runStep('Server: Ruff Lint', py, ['-m', 'ruff', 'check', 'app', 'tests'], serverDir);
    runStep('Client: ESLint', npmCmd, ['run', 'lint'], clientDir);
    break;

  case 'typecheck':
    runStep('Client: TypeScript Check', npmCmd, ['run', 'typecheck'], clientDir);
    break;

  case 'build':
    runStep('Contracts: Hardhat Compile', npxCmd, ['hardhat', 'compile'], contractsDir);
    runStep('Server: Python Bytecode Check', py, ['-m', 'compileall', '-q', 'app'], serverDir);
    runStep('Client: Vite Build', npmCmd, ['run', 'build'], clientDir);
    break;

  default:
    console.error(`Unknown mode: ${mode}. Expected one of: test, lint, typecheck, build`);
    process.exit(1);
}

console.log(`\n[OK] Monorepo '${mode}' succeeded across all tiers.`);
