// Versión de escritorio. La portable guarda todo en una carpeta al lado del .exe.
const { app, BrowserWindow, protocol, net, shell, session, Menu } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

if (process.env.PORTABLE_EXECUTABLE_DIR) app.setPath('userData', path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'GeoCeldas-datos'));
if (!app.requestSingleInstanceLock()) app.quit();

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const RAIZ = app.isPackaged ? path.join(__dirname, 'www') : path.join(__dirname, '..');
let ventana;

function crear() {
  ventana = new BrowserWindow({ width: 1440, height: 900, minWidth: 380, minHeight: 500, backgroundColor: '#eef1f2', icon: path.join(RAIZ, 'iconos/icono-512.png'), webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } });
  const externo = (u) => { if (/^https:\/\/(www\.(google\.com\/maps|openstreetmap\.org)\/|ollama\.com\/download$)/.test(u)) shell.openExternal(u); };
  ventana.webContents.setWindowOpenHandler(({ url }) => {
    if (url === 'app://geoceldas/manual.html') return { action: 'allow', overrideBrowserWindowOptions: { width: 960, height: 860 } };
    externo(url); return { action: 'deny' };
  });
  ventana.webContents.on('will-navigate', (e, u) => { if (!u.startsWith('app://geoceldas/')) e.preventDefault(); });
  ventana.loadURL('app://geoceldas/index.html');
}

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const u = new URL(req.url), f = path.normalize(path.join(RAIZ, decodeURIComponent(u.pathname)));
    if (u.host !== 'geoceldas' || !f.startsWith(RAIZ + path.sep)) return new Response('', { status: 404 });
    return net.fetch(pathToFileURL(f).toString());
  });
  // OpenStreetMap pide que cada aplicación se identifique.
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://*.openstreetmap.org/*', 'https://overpass-api.de/*', 'https://overpass.private.coffee/*'] }, (d, cb) => cb({ requestHeaders: { ...d.requestHeaders, 'User-Agent': 'GeoCeldas/' + app.getVersion() } }));
  session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(p === 'persistent-storage' || p === 'clipboard-sanitized-write' || /^(local-network|loopback-network)/.test(p)));
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  crear();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) crear(); });
});
app.on('second-instance', () => { if (ventana) { if (ventana.isMinimized()) ventana.restore(); ventana.focus(); } });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
