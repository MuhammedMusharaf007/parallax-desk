const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  protocol,
  session,
  shell,
} = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const IS_DEV = Boolean(process.env.VITE_DEV_SERVER_URL);
const DEV_URL = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
const DIST_DIR = path.join(__dirname, '..', 'dist');
const ICON_PATH = path.join(__dirname, '..', 'public', 'icon.png');

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'ms-settings:']);
const ALLOWED_WINDOWS_COMMANDS = new Set([
  'explorer.exe',
  'wt.exe',
  'notepad.exe',
  'calc.exe',
  'taskmgr.exe',
  'cmd.exe',
  'powershell.exe',
  'code',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.woff2': 'font/woff2',
};

// Register privileged app:// scheme before app ready so MediaPipe WASM + getUserMedia work offline
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

let mainWindow = null;
let tray = null;
let lastCpuTimes = sampleCpuTimes();

function sampleCpuTimes() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    for (const key of Object.keys(cpu.times)) {
      total += cpu.times[key];
    }
    idle += cpu.times.idle;
  }
  return { idle, total };
}

function getCpuUsagePercent() {
  const current = sampleCpuTimes();
  const idleDiff = current.idle - lastCpuTimes.idle;
  const totalDiff = current.total - lastCpuTimes.total;
  lastCpuTimes = current;
  if (totalDiff <= 0) return 0;
  return Math.max(0, Math.min(100, (1 - idleDiff / totalDiff) * 100));
}

function registerAppProtocol() {
  protocol.handle('app', async (request) => {
    const reqUrl = new URL(request.url);
    let relPath = decodeURIComponent(reqUrl.pathname || '/');
    if (relPath === '/' || relPath === '') {
      relPath = '/index.html';
    }
    const normalized = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(DIST_DIR, normalized);

    if (!filePath.startsWith(DIST_DIR)) {
      return new Response('Forbidden', { status: 403 });
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(DIST_DIR, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = fs.readFileSync(filePath);
    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache',
      },
    });
  });
}

function builtinWindowsShortcuts() {
  return [
    {
      id: 'sys-explorer',
      name: 'File Explorer',
      subtitle: 'Windows Explorer',
      category: 'system',
      target: 'explorer.exe',
      targetType: 'command',
      iconKey: 'folder',
      pinnedToDock: true,
      accent: '#c99c58',
    },
    {
      id: 'sys-terminal',
      name: 'Terminal',
      subtitle: 'Windows Terminal',
      category: 'system',
      target: 'wt.exe',
      targetType: 'command',
      iconKey: 'terminal',
      pinnedToDock: true,
      accent: '#8da8be',
    },
    {
      id: 'sys-notepad',
      name: 'Notepad',
      subtitle: 'Text Editor',
      category: 'system',
      target: 'notepad.exe',
      targetType: 'command',
      iconKey: 'file-text',
      pinnedToDock: false,
    },
    {
      id: 'sys-settings',
      name: 'Settings',
      subtitle: 'Windows System',
      category: 'system',
      target: 'ms-settings:',
      targetType: 'url',
      iconKey: 'settings',
      pinnedToDock: false,
    },
    {
      id: 'sys-calc',
      name: 'Win Calc',
      subtitle: 'Calculator',
      category: 'system',
      target: 'calc.exe',
      targetType: 'command',
      iconKey: 'calculator',
      pinnedToDock: false,
    },
    {
      id: 'sys-taskmgr',
      name: 'Task Manager',
      subtitle: 'Performance Monitor',
      category: 'system',
      target: 'taskmgr.exe',
      targetType: 'command',
      iconKey: 'activity',
      pinnedToDock: false,
    },
    {
      id: 'app-github',
      name: 'GitHub',
      subtitle: 'Browser',
      category: 'installed',
      target: 'https://github.com',
      targetType: 'url',
      iconKey: 'git-branch',
      pinnedToDock: false,
    },
  ];
}

function walkLnkFiles(rootDir, maxDepth = 3, depth = 0, out = []) {
  if (depth > maxDepth || !fs.existsSync(rootDir) || out.length >= 60) return out;
  let entries;
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (out.length >= 60) break;
    const full = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      walkLnkFiles(full, maxDepth, depth + 1, out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.lnk')) {
      out.push(full);
    }
  }
  return out;
}

async function scanWindowsApps() {
  const results = [...builtinWindowsShortcuts()];
  if (process.platform !== 'win32') {
    return results;
  }

  const dirs = [
    path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  ].filter(Boolean);

  const lnkFiles = [];
  for (const dir of dirs) {
    walkLnkFiles(dir, 3, 0, lnkFiles);
  }

  const seenNames = new Set(results.map((r) => r.name.toLowerCase()));
  const skipPattern = /(uninstall|readme|help|documentation|manual|license|release notes)/i;

  for (const lnkPath of lnkFiles) {
    const rawName = path.basename(lnkPath, '.lnk').trim();
    if (!rawName || skipPattern.test(rawName)) continue;
    const key = rawName.toLowerCase();
    if (seenNames.has(key)) continue;

    let targetPath = lnkPath;
    try {
      const linkInfo = shell.readShortcutLink(lnkPath);
      if (linkInfo && linkInfo.target && fs.existsSync(linkInfo.target)) {
        targetPath = linkInfo.target;
      }
    } catch {
      // Use .lnk directly if readShortcutLink fails
    }

    let iconDataUrl;
    try {
      const img = await app.getFileIcon(targetPath, { size: 'normal' });
      if (!img.isEmpty()) {
        iconDataUrl = img.toDataURL();
      }
    } catch {
      iconDataUrl = undefined;
    }

    seenNames.add(key);
    results.push({
      id: `win-${Buffer.from(lnkPath).toString('base64url').slice(0, 14)}`,
      name: rawName,
      subtitle: 'Start Menu App',
      category: 'installed',
      target: lnkPath,
      targetType: 'path',
      iconKey: 'app-window',
      iconDataUrl,
      pinnedToDock: false,
    });

    if (results.length >= 48) break;
  }

  return results;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    frame: false,
    backgroundColor: '#121316',
    title: 'ParallaxDesk',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('desktop:windowState', {
      maximized: true,
      fullscreen: mainWindow.isFullScreen(),
    });
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('desktop:windowState', {
      maximized: false,
      fullscreen: mainWindow.isFullScreen(),
    });
  });

  mainWindow.on('enter-full-screen', () => {
    mainWindow?.webContents.send('desktop:windowState', {
      maximized: mainWindow.isMaximized(),
      fullscreen: true,
    });
  });

  mainWindow.on('leave-full-screen', () => {
    mainWindow?.webContents.send('desktop:windowState', {
      maximized: mainWindow.isMaximized(),
      fullscreen: false,
    });
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
        void shell.openExternal(url);
      }
    } catch {
      // Invalid URL
    }
    return { action: 'deny' };
  });

  if (IS_DEV) {
    void mainWindow.loadURL(DEV_URL);
  } else {
    void mainWindow.loadURL('app://parallaxdesk/index.html');
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray() {
  if (!fs.existsSync(ICON_PATH)) return;
  const img = nativeImage.createFromPath(ICON_PATH).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('ParallaxDesk — 3D Spatial Desktop');

  const buildMenu = () => {
    const login = app.getLoginItemSettings();
    return Menu.buildFromTemplate([
      {
        label: 'Show / Hide ParallaxDesk',
        click: () => {
          if (!mainWindow) return createWindow();
          if (mainWindow.isVisible()) {
            mainWindow.hide();
          } else {
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      {
        label: 'Recenter Head View (Alt+Shift+3)',
        click: () => {
          mainWindow?.webContents.send('desktop:recenter');
        },
      },
      { type: 'separator' },
      {
        label: 'Start with Windows',
        type: 'checkbox',
        checked: Boolean(login.openAtLogin),
        click: (menuItem) => {
          app.setLoginItemSettings({ openAtLogin: menuItem.checked });
        },
      },
      { type: 'separator' },
      {
        label: 'Quit ParallaxDesk',
        click: () => {
          app.quit();
        },
      },
    ]);
  };

  tray.setContextMenu(buildMenu());
  tray.on('click', () => {
    if (!mainWindow) return createWindow();
    if (mainWindow.isVisible()) mainWindow.focus();
    else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
  tray.on('right-click', () => {
    tray?.setContextMenu(buildMenu());
  });
}

function setupIpc() {
  ipcMain.handle('desktop:getSystemInfo', () => {
    const totalGb = os.totalmem() / (1024 ** 3);
    const freeGb = os.freemem() / (1024 ** 3);
    return {
      cpuPercent: getCpuUsagePercent(),
      memoryUsedGb: Math.max(0, totalGb - freeGb),
      memoryTotalGb: totalGb,
      hostname: os.hostname(),
      platform: os.platform(),
      arch: os.arch(),
      uptimeSeconds: os.uptime(),
      isElectron: true,
    };
  });

  ipcMain.handle('desktop:scanWindowsApps', async () => scanWindowsApps());

  ipcMain.handle('desktop:launchApp', async (_event, target, targetType) => {
    if (typeof target !== 'string' || target.trim().length === 0) {
      return { ok: false, error: 'Empty target' };
    }
    const clean = target.trim();
    try {
      if (targetType === 'url' || /^(https?|ms-settings):/i.test(clean)) {
        const parsed = new URL(clean);
        if (!ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
          return { ok: false, error: `Unsupported protocol: ${parsed.protocol}` };
        }
        await shell.openExternal(clean);
        mainWindow?.blur();
        return { ok: true };
      }

      if (targetType === 'command' && ALLOWED_WINDOWS_COMMANDS.has(clean.toLowerCase())) {
        const child = spawn(clean, [], {
          detached: true,
          stdio: 'ignore',
          windowsHide: false,
        });
        child.unref();
        mainWindow?.blur();
        return { ok: true };
      }

      const errMsg = await shell.openPath(clean);
      if (errMsg) {
        return { ok: false, error: errMsg };
      }
      mainWindow?.blur();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('desktop:pickAppShortcut', async () => {
    const res = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Add App or Shortcut to ParallaxDesk',
      properties: ['openFile'],
      filters: [
        { name: 'Applications & Shortcuts', extensions: ['exe', 'lnk', 'bat', 'cmd', 'appref-ms'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (res.canceled || !res.filePaths[0]) {
      return { canceled: true };
    }
    const target = res.filePaths[0];
    const name = path.basename(target, path.extname(target));
    let iconDataUrl;
    try {
      const icon = await app.getFileIcon(target, { size: 'normal' });
      if (!icon.isEmpty()) iconDataUrl = icon.toDataURL();
    } catch {
      iconDataUrl = undefined;
    }
    return {
      canceled: false,
      name,
      target,
      targetType: 'path',
      iconDataUrl,
    };
  });

  ipcMain.handle('desktop:windowControl', (_event, action) => {
    if (!mainWindow) return;
    switch (action) {
      case 'minimize':
        mainWindow.minimize();
        break;
      case 'maximize':
        if (mainWindow.isMaximized()) mainWindow.unmaximize();
        else mainWindow.maximize();
        break;
      case 'fullscreen':
        mainWindow.setFullScreen(!mainWindow.isFullScreen());
        break;
      case 'hide':
        mainWindow.hide();
        break;
      case 'close':
        mainWindow.close();
        break;
      default:
        break;
    }
  });

  ipcMain.handle('desktop:setAutoLaunch', (_event, enabled) => {
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    return Boolean(app.getLoginItemSettings().openAtLogin);
  });

  ipcMain.handle('desktop:getAutoLaunch', () => Boolean(app.getLoginItemSettings().openAtLogin));
}

app.whenReady().then(() => {
  // Auto-grant webcam permission for local app & dev server origins
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    const origin = details.requestingUrl || '';
    const isTrustedOrigin =
      origin.startsWith('app://') ||
      origin.startsWith('http://localhost:') ||
      origin.startsWith('http://127.0.0.1:');
    if (permission === 'media' && isTrustedOrigin) {
      callback(true);
      return;
    }
    callback(permission === 'media');
  });

  registerAppProtocol();
  setupIpc();
  createWindow();
  createTray();

  globalShortcut.register('Alt+Shift+3', () => {
    mainWindow?.webContents.send('desktop:recenter');
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
