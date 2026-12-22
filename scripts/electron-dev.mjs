import { spawn } from 'node:child_process';
import waitOn from 'wait-on';

const DEV_URL = 'http://localhost:5173';
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';
const npxCmd = isWin ? 'npx.cmd' : 'npx';

const viteProc = spawn(npmCmd, ['run', 'dev', '--', '--port', '5173', '--strictPort'], {
  stdio: 'inherit',
  shell: isWin,
});

const cleanup = () => {
  if (!viteProc.killed) viteProc.kill();
};

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

try {
  await waitOn({ resources: ['tcp:5173'], timeout: 20000 });
  const electronProc = spawn(npxCmd, ['electron', '.'], {
    stdio: 'inherit',
    shell: isWin,
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: DEV_URL,
    },
  });
  electronProc.on('close', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });
} catch (err) {
  console.error('[electron:dev] Failed to start:', err);
  cleanup();
  process.exit(1);
}
