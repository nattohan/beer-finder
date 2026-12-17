const { app, BrowserWindow, shell } = require("electron");
const path = require("path");
function create() {
  const win = new BrowserWindow({
    width: 1100, height: 860, minWidth: 380, title: "Beer Finder", autoHideMenuBar: true,
    backgroundColor: "#f5b400",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("file://")) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); }
  });
  win.loadFile(path.join(__dirname, "www", "index.html"));
}
app.whenReady().then(create);
app.on("window-all-closed", () => app.quit());
