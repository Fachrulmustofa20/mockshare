const { app, BrowserWindow, shell } = require('electron');
const net = require('node:net');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let serverInstance = null;

function findAvailablePort(preferredPort) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => {
      const fallback = net.createServer();
      fallback.listen(0, '127.0.0.1', () => {
        const addr = fallback.address();
        const port = typeof addr === 'object' && addr ? addr.port : 3001;
        fallback.close(() => resolve(port));
      });
    });
    tester.once('listening', () => {
      tester.close(() => resolve(preferredPort));
    });
    tester.listen(preferredPort, '127.0.0.1');
  });
}

const fs = require('node:fs');

async function startEmbeddedServer() {
  const isPackaged = app.isPackaged;
  const dataDir = path.join(app.getPath('userData'), 'data');
  const clientDist = isPackaged
    ? path.join(process.resourcesPath, 'client-dist')
    : path.resolve(__dirname, '../client/dist');
  const serverBundle = isPackaged
    ? path.join(process.resourcesPath, 'server-bundle.mjs')
    : path.resolve(__dirname, 'server-bundle.mjs');

  process.env.MOCKSHARE_EMBEDDED = '1';
  process.env.MOCKSHARE_DATA_DIR = dataDir;
  process.env.MOCKSHARE_CLIENT_DIST = clientDist;

  let preferredPort = 4785;
  try {
    const settingsFile = path.join(dataDir, 'settings.json');
    if (fs.existsSync(settingsFile)) {
      const parsed = JSON.parse(fs.readFileSync(settingsFile, 'utf-8'));
      if (typeof parsed.port === 'number' && parsed.port >= 1024 && parsed.port <= 65535) {
        preferredPort = parsed.port;
      }
    }
  } catch {
    // Use default port
  }

  const port = await findAvailablePort(preferredPort);
  const { startServer } = await import(pathToFileURL(serverBundle).href);
  serverInstance = startServer(port, (newPort) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadURL(`http://localhost:${newPort}`);
    }
  });
  return port;
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'MockShare',
    backgroundColor: '#F5F5F4',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.loadURL(`http://localhost:${port}`);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  const port = await startEmbeddedServer();
  createWindow(port);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(port);
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (serverInstance && typeof serverInstance.close === 'function') {
    serverInstance.close();
  }
});
