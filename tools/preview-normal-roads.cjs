const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
app.whenReady().then(async () => {
  const window = new BrowserWindow({ width: 1000, height: 720, show: false, webPreferences: { backgroundThrottling: false } });
  const page = process.argv[2] === 'traffic' ? 'preview-traffic.html' : 'preview-normal-roads.html';
  await window.loadFile(path.join(__dirname, page));
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await window.webContents.executeJavaScript('window.previewReady === true')) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  if (!await window.webContents.executeJavaScript('window.previewReady === true')) throw Error('Preview failed to render');
  const data = await window.webContents.executeJavaScript('document.querySelector("canvas").toDataURL("image/png").split(",")[1]');
  const output = path.join(__dirname, page === 'preview-traffic.html' ? '../artifacts/traffic-verified.png' : '../artifacts/normal-roads-verified.png');
  fs.writeFileSync(output, Buffer.from(data, 'base64'));
  console.log(output);
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
