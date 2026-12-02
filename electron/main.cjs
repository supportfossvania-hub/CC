const { app, BrowserWindow, ipcMain, screen } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");
const readline = require("node:readline");
const DiscordRPC = require("discord-rpc");

app.setName("Civic Consequences");

const SAVE_LIBRARY_FILE = "civic-consequences-save-library.json";
const DEVELOPMENTAL_SAVE_FILE = "civic-consequences-developmental-testing.city";
const IS_SMOKE_TEST = process.argv.includes("--smoke-test");
const DISCORD_APPLICATION_ID = "1544151002943590520";
const PRESENCE_MODE = process.env.CIVIC_CONSEQUENCES_PRESENCE_MODE === "release" ? "release" : "development";
const PRESENCE_ASSETS = { large: "cc-city", small: "cc-tools" };
if (IS_SMOKE_TEST) app.setPath("userData", path.join(app.getPath("temp"), "city-life-simulator-smoke"));
let roleWorker = null;
let roleRequestId = 1;
const roleRequests = new Map();
let discordRpc = null;
let discordPresenceReady = false;
let lastPresenceSignature = "";
let lastPresenceUpdate = 0;
const presenceStartedAt = Math.floor(Date.now() / 1000);

function createWindow() {
  const display = readDisplaySettings();
  const window = new BrowserWindow({
    show: !IS_SMOKE_TEST,
    width: display.width,
    height: display.height,
    minWidth: 960,
    minHeight: 540,
    resizable: true,
    useContentSize: true,
    // Native fullscreen must not suppress Command-Tab, Spotlight, or other
    // operating-system controls. Kiosk mode traps those controls on macOS.
    kiosk: false,
    fullscreen: !IS_SMOKE_TEST,
    frame: IS_SMOKE_TEST,
    fullscreenable: true,
    simpleFullscreen: false,
    autoHideMenuBar: true,
    title: "Civic Consequences",
    icon: path.join(__dirname, "..", "assets", "branding", "civic-consequences-app-icon.png"),
    backgroundColor: "#e7d0a7",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (IS_SMOKE_TEST) {
    attachSmokeTest(window);
  }

  window.loadFile(path.join(__dirname, "..", "index.html"));
  window.once("ready-to-show", () => {
    if (IS_SMOKE_TEST) return;
    window.show();
    // A game boot must own the display even if an older build persisted a
    // windowed preference. Native fullscreen preserves normal OS shortcuts.
    window.setFullScreen(true);
    window.focus();
    // macOS can otherwise leave a newly launched fullscreen Electron window
    // behind the active app or on an unselected space.
    window.moveTop();
  });
}

app.whenReady().then(() => {
  if (IS_SMOKE_TEST) {
    // Smoke checks must start from an empty save library. Reusing the prior
    // temporary city changes loan capacity and makes the test order-dependent.
    return fs.rm(app.getPath("userData"), { recursive: true, force: true }).then(startApplication);
  }
  startApplication();
});

function startApplication() {
  // The development build runs inside Electron.app on macOS. Explicitly set
  // its Dock icon so the game never presents as the Electron sample app.
  if (process.platform === "darwin" && app.dock) {
    app.dock.setIcon(path.join(__dirname, "..", "assets", "branding", "civic-consequences-app-icon.png"));
  }
  registerIpc();
  startDiscordPresence();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
}

app.on("window-all-closed", () => {
  app.quit();
});

app.on("before-quit", () => {
  roleWorker?.kill();
  discordRpc?.destroy().catch(() => {});
});

function startDiscordPresence() {
  if (IS_SMOKE_TEST) return;
  discordRpc = new DiscordRPC.Client({ transport: "ipc" });
  discordRpc.on("error", () => {
    discordPresenceReady = false;
  });
  discordRpc.on("disconnected", () => {
    discordPresenceReady = false;
  });
  discordRpc.on("ready", () => {
    discordPresenceReady = true;
    publishDiscordPresence({ homeOpen: true });
  });
  discordRpc.login({ clientId: DISCORD_APPLICATION_ID }).catch(() => {
    // Discord is optional. The game must launch normally when its desktop app
    // is not installed, is closed, or has Rich Presence disabled.
    discordRpc = null;
  });
}

function publishDiscordPresence(input = {}) {
  if (!discordPresenceReady || !discordRpc) return;
  const paused = Boolean(input.paused);
  const homeOpen = Boolean(input.homeOpen);
  const development = PRESENCE_MODE === "development";
  const townName = homeOpen ? null : safePresenceText(input.townName, "Civic Consequences");
  const population = homeOpen ? null : Math.max(0, Number(input.population) || 0).toLocaleString("en-US");
  const activity = {
    details: development ? "Developing Civic Consequences" : homeOpen ? "At the mayoral desk" : `Mayor of ${townName}`,
    state: homeOpen ? "Planning the next city" : `${population} citizens${paused ? " • Paused" : " • City in motion"}`,
    startTimestamp: presenceStartedAt,
    largeImageKey: PRESENCE_ASSETS.large,
    largeImageText: "Civic Consequences",
    smallImageKey: development ? PRESENCE_ASSETS.small : undefined,
    smallImageText: development ? "Development build" : undefined,
    instance: false,
  };
  const signature = JSON.stringify(activity);
  const now = Date.now();
  if (signature === lastPresenceSignature || now - lastPresenceUpdate < 5000) return;
  lastPresenceSignature = signature;
  lastPresenceUpdate = now;
  discordRpc.setActivity(activity).catch(() => {});
}

function safePresenceText(value, fallback) {
  const text = String(value ?? "").trim().replace(/[\r\n]+/g, " ");
  return (text || fallback).slice(0, 128);
}

function registerIpc() {
  ipcMain.handle("save-local-save", async (_event, content, requestedSlot = 1) => {
    const slot = normalizeSlot(requestedSlot);
    const filePath = path.join(app.getPath("userData"), `civic-consequences-slot-${slot}.city`);
    await fs.writeFile(filePath, content, "utf8");
    return filePath;
  });
  ipcMain.on("final-save", (event, content, requestedSlot = 1) => {
    const slot = normalizeSlot(requestedSlot);
    const filePath = path.join(app.getPath("userData"), requestedSlot === "developmental-testing" ? DEVELOPMENTAL_SAVE_FILE : `civic-consequences-slot-${slot}.city`);
    try {
      require("node:fs").writeFileSync(filePath, content, "utf8");
      event.returnValue = true;
    } catch {
      event.returnValue = false;
    }
  });

  ipcMain.handle("load-local-save", async (_event, requestedSlot = 1) => {
    const slot = normalizeSlot(requestedSlot);
    return (await readExistingSlot(slot))?.raw ?? null;
  });

  ipcMain.handle("delete-local-save", async (_event, requestedSlot = 1) => {
    const slot = normalizeSlot(requestedSlot);
    let deleted = false;
    for (const prefix of ["civic-consequences-slot", "city-life-slot"]) {
      for (const extension of ["city", "citylife", "json"]) {
        try { await fs.unlink(path.join(app.getPath("userData"), `${prefix}-${slot}.${extension}`)); deleted = true; } catch (error) { if (error.code !== "ENOENT") throw error; }
      }
    }
    return deleted;
  });

  ipcMain.handle("list-local-saves", async () => {
    const library = await readSaveLibrary();
    return Promise.all(Array.from({ length: library.slotCount }, (_, index) => index + 1).map(async (slot) => {
      try {
        const existing = await readExistingSlot(slot);
        if (!existing) return { slot, exists: false };
        const raw = existing.raw;
        const parsed = JSON.parse(raw);
        return {
          slot,
          exists: true,
          townName: parsed.world?.city?.name ?? "Unnamed Town",
          population: parsed.world?.stats?.population ?? 0,
          funds: parsed.world?.city?.funds ?? 0,
          savedAt: parsed.savedAt ?? null,
        };
      } catch (error) {
        return { slot, exists: false, error: "Unreadable save" };
      }
    }));
  });

  ipcMain.handle("add-local-save-slot", async () => {
    const library = await readSaveLibrary();
    library.slotCount += 1;
    await writeSaveLibrary(library);
    return library.slotCount;
  });

  ipcMain.handle("get-developmental-record", async () => {
    try {
      const raw = await fs.readFile(path.join(app.getPath("userData"), DEVELOPMENTAL_SAVE_FILE), "utf8");
      const parsed = JSON.parse(raw);
      return { id: "developmental-testing", townName: "Developmental Testing", reserved: true, exists: true, population: parsed.world?.stats?.population ?? 0, funds: parsed.world?.city?.funds ?? 0 };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      return { id: "developmental-testing", townName: "Developmental Testing", reserved: true, exists: false };
    }
  });
  ipcMain.handle("save-developmental-record", async (_event, content) => {
    await fs.writeFile(path.join(app.getPath("userData"), DEVELOPMENTAL_SAVE_FILE), content, "utf8");
    return true;
  });
  ipcMain.handle("load-developmental-record", async () => {
    try { return await fs.readFile(path.join(app.getPath("userData"), DEVELOPMENTAL_SAVE_FILE), "utf8"); } catch (error) { if (error.code === "ENOENT") return null; throw error; }
  });

  ipcMain.handle("get-display-settings", () => readDisplaySettings());
  ipcMain.handle("apply-display-settings", async (event, requested = {}) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const settings = sanitizeDisplaySettings(requested);
    await fs.writeFile(path.join(app.getPath("userData"), "civic-consequences-display.json"), JSON.stringify(settings), "utf8");
    if (!window) return settings;
    window.setFullScreen(false);
    window.setResizable(false);
    if (settings.mode === "windowed") {
      const workArea = screen.getPrimaryDisplay().workArea;
      window.setBounds({ width: settings.width, height: settings.height, x: Math.round(workArea.x + (workArea.width - settings.width) / 2), y: Math.round(workArea.y + (workArea.height - settings.height) / 2) });
    } else {
      window.setFullScreen(true);
    }
    return settings;
  });

  ipcMain.handle("quit-game", () => app.quit());

  ipcMain.on("update-discord-presence", (_event, presence) => publishDiscordPresence(presence));

  ipcMain.handle("local-ai-status", async () => getLocalAiStatus());
  ipcMain.handle("generate-role-dialogue", async (_event, prompt, seed = 1) => generateRoleDialogue(prompt, seed));

}

async function readExistingSlot(slot) {
  for (const prefix of ["civic-consequences-slot", "city-life-slot"]) {
    for (const extension of ["city", "citylife", "json"]) {
      const filePath = path.join(app.getPath("userData"), `${prefix}-${slot}.${extension}`);
      try { return { raw: await fs.readFile(filePath, "utf8"), filePath }; } catch (error) { if (error.code !== "ENOENT") throw error; }
    }
  }
  return null;
}

function getLocalAiStatus() {
  return new Promise((resolve) => {
    const script = path.join(__dirname, "..", "ai", "local_role_engine.py");
    const child = spawn("python3", [script, "--status"], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => resolve({ available: false, reason: error.message }));
    child.on("close", () => {
      try {
        resolve(JSON.parse(stdout));
      } catch {
        resolve({ available: false, reason: stderr || "The local AI status check failed." });
      }
    });
  });
}

function ensureRoleWorker() {
  if (roleWorker && !roleWorker.killed) return roleWorker;
  const script = path.join(__dirname, "..", "ai", "local_role_engine.py");
  roleWorker = spawn("python3", ["-u", script], { stdio: ["pipe", "pipe", "pipe"] });
  const lines = readline.createInterface({ input: roleWorker.stdout });
  lines.on("line", (line) => {
    try {
      const response = JSON.parse(line);
      const pending = roleRequests.get(response.id);
      if (!pending) return;
      clearTimeout(pending.timeout);
      roleRequests.delete(response.id);
      pending.resolve(response);
    } catch {
      // Model diagnostics are ignored; valid worker responses are JSON lines.
    }
  });
  roleWorker.on("exit", () => {
    for (const pending of roleRequests.values()) {
      clearTimeout(pending.timeout);
      pending.resolve({ ok: false, error: "The local role engine stopped." });
    }
    roleRequests.clear();
    roleWorker = null;
  });
  return roleWorker;
}

function generateRoleDialogue(prompt, seed) {
  return new Promise((resolve) => {
    const worker = ensureRoleWorker();
    const id = roleRequestId++;
    const timeout = setTimeout(() => {
      roleRequests.delete(id);
      resolve({ ok: false, error: "Local generation timed out." });
    }, 180000);
    roleRequests.set(id, { resolve, timeout });
    worker.stdin.write(`${JSON.stringify({ id, mode: "civic_roleplay", prompt, seed })}\n`);
  });
}

function normalizeSlot(value) {
  const slot = Number(value);
  return Number.isInteger(slot) && slot > 0 ? slot : 1;
}

async function readSaveLibrary() {
  try {
    const raw = await fs.readFile(path.join(app.getPath("userData"), SAVE_LIBRARY_FILE), "utf8");
    const library = JSON.parse(raw);
    return { slotCount: Math.max(4, Number(library.slotCount) || 4) };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { slotCount: 4 };
  }
}

async function writeSaveLibrary(library) {
  await fs.writeFile(path.join(app.getPath("userData"), SAVE_LIBRARY_FILE), JSON.stringify(library), "utf8");
}

function readDisplaySettings() {
  try {
    const raw = require("node:fs").readFileSync(path.join(app.getPath("userData"), "civic-consequences-display.json"), "utf8");
    return sanitizeDisplaySettings(JSON.parse(raw));
  } catch {
    return { mode: "fullscreen", width: 1600, height: 900 };
  }
}

function sanitizeDisplaySettings(value) {
  const presets = [[1280, 720], [1280, 800], [1366, 768], [1440, 900], [1600, 900], [1920, 1080], [1920, 1200], [2560, 1080], [2560, 1440], [3440, 1440], [3840, 2160]];
  const requestedWidth = Number(value.width) || 1600;
  const requestedHeight = Number(value.height) || 900;
  const [width, height] = presets.reduce((closest, preset) => (
    Math.abs(preset[0] - requestedWidth) + Math.abs(preset[1] - requestedHeight) < Math.abs(closest[0] - requestedWidth) + Math.abs(closest[1] - requestedHeight) ? preset : closest
  ), [1600, 900]);
  const mode = ["fullscreen", "borderless", "windowed"].includes(value.mode) ? value.mode : "fullscreen";
  return { mode, width, height };
}

function attachSmokeTest(window) {
  const consoleMessages = [];
  let failed = false;

  window.webContents.on("console-message", (_event, level, message) => {
    consoleMessages.push({ level, message });
  });

  window.webContents.on("render-process-gone", (_event, details) => {
    failed = true;
    console.error("Smoke test failed: renderer exited unexpectedly.", details.reason);
    app.exit(1);
  });

  window.webContents.on("did-finish-load", async () => {
    try {
      await wait(3000);
      const initial = await window.webContents.executeJavaScript(`
        ({
          title: document.querySelector('.hero h1')?.textContent,
          population: document.getElementById('population-label')?.textContent,
          funds: document.getElementById('funds-label')?.textContent,
          citizenCards: document.querySelectorAll('.citizen-card').length,
          saveSlots: document.querySelectorAll('[data-save-slot]').length,
          launcherButtons: document.querySelectorAll('#launcher-menu button').length,
          developmentalRecord: document.getElementById('developmental-record')?.textContent,
          displaySettings: Boolean(document.getElementById('display-mode-input') && document.getElementById('display-resolution-input')),
          buildCategories: document.querySelectorAll('[data-build-category]').length,
          noSafetyCategory: !document.querySelector('[data-build-category="safety"]'),
          noDashboard: !document.getElementById('people-button') && !document.getElementById('people-drawer'),
          noUtilitiesPanel: !document.getElementById('utilities-label'),
          noResidentDirectory: !document.getElementById('citizen-list'),
          removedCivicWeb: !document.getElementById('town-os-app') && !document.getElementById('computer-launch-button'),
          removedLawmaking: !document.getElementById('laws-modal') && !document.getElementById('open-laws-button'),
          noUndoRoadControl: !document.getElementById('undo-road-button'),
          noFitCityControl: !document.getElementById('zoom-reset-button'),
          noSoundControl: !document.getElementById('sound-button'),
          removedFileControls: !document.getElementById('export-button') && !document.getElementById('import-input') && !document.getElementById('home-button'),
          menuButtons: document.querySelectorAll('#game-menu [data-panel]').length,
          firstMenu: document.querySelector('#game-menu [data-panel]')?.dataset.panel,
          oldMapModes: document.querySelectorAll('#inspect-mode-button, #electricity-view-button, #plumbing-view-button, #crime-view-button').length,
          noPageScroll: document.documentElement.scrollHeight <= window.innerHeight + 1
        })
      `);

      await window.webContents.executeJavaScript(`
        localStorage.removeItem('city-life-high-speed-warning-seen');
        document.getElementById('launcher-play-button')?.click();
        document.querySelector('#save-slot-list [data-save-slot]')?.click();
        const townInput = document.getElementById('town-name-input');
        if (townInput) townInput.value = 'Smoke Junction';
        document.getElementById('town-form')?.requestSubmit();
        document.querySelector('[data-value="10"]')?.click();
      `);
      await wait(1800);
      const advanced = await window.webContents.executeJavaScript(`
        ({
          date: document.getElementById('date-label')?.textContent,
          naturalDate: /[A-Z][a-z]+ \\d+(st|nd|rd|th), \\d{4}/.test(document.getElementById('date-label')?.textContent || ''),
          status: document.getElementById('status-line')?.textContent
        })
      `);
      const featureCheck = await window.webContents.executeJavaScript(`
        (() => {
          document.querySelector('[data-panel="city"]')?.click();
          const cityHallVisible = !document.querySelector('[data-menu-panel="city"]')?.classList.contains('hidden');
          document.querySelector('[data-panel="inspect"]')?.click();
          const inspectActive = document.querySelector('[data-panel="inspect"]')?.classList.contains('active');
          const inspectClosesMenus = [...document.querySelectorAll('[data-menu-panel]')].every((panel) => panel.classList.contains('hidden'));
          document.querySelector('[data-panel="finance"]')?.click();
          const fundsBefore = document.getElementById('funds-label')?.textContent;
          document.querySelector('[data-loan-product="civic-starter"]')?.click();
          document.getElementById('zoom-in-button')?.click();
          document.querySelector('[data-panel="growth"]')?.click();
          const growthPanel = document.querySelector('[data-menu-panel="growth"]');
          const lastGoal = document.querySelector('.goal-card:last-child');
          document.querySelector('[data-panel="build"]')?.click();
          document.querySelector('[data-build-category="electricity"]')?.click();
          const electricityTools = document.querySelectorAll('[data-value="powerLine"], [data-value="powerPlant"], [data-value="bulldozePower"]').length;
          document.querySelector('[data-build-category="plumbing"]')?.click();
          const plumbingTools = document.querySelectorAll('[data-value="pipe"], [data-value="bulldozePipe"]').length;
          document.querySelector('[data-build-category="services"]')?.click();
          const servicesLockedMessage = document.getElementById('tool-grid')?.textContent.includes('250 residents');
          document.querySelector('[data-build-category="zoning"]')?.click();
          const lowDensityTool = Boolean(document.querySelector('[data-value="residentialLow"]'));
          const highDensityLocked = document.querySelector('[data-value="residentialHigh"]')?.dataset.locked === 'true';
          document.getElementById('expand-town-button')?.click();
          const landOverview = !document.getElementById('land-overview-modal')?.classList.contains('hidden');
          const landSectors = document.querySelectorAll('.land-sector').length;
          document.getElementById('land-overview-close')?.click();
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          const escapeOpensPause = !document.getElementById('exit-menu-modal')?.classList.contains('hidden');
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          const escapeClosesPause = document.getElementById('exit-menu-modal')?.classList.contains('hidden');
          return {
            fundsBefore,
            fundsAfter: document.getElementById('funds-label')?.textContent,
            activeLoans: document.querySelectorAll('[data-repay-loan]').length,
            zoom: document.getElementById('zoom-label')?.textContent,
          townName: document.getElementById('town-name-label')?.textContent,
          goals: document.querySelectorAll('.goal-card').length,
          upgrades: document.querySelectorAll('.upgrade-card').length,
          growthFits: Boolean(growthPanel && lastGoal && lastGoal.getBoundingClientRect().bottom <= growthPanel.getBoundingClientRect().bottom),
          highSpeedWarningSeen: localStorage.getItem('city-life-high-speed-warning-seen') === '1',
          lockedTenSpeed: document.querySelector('[data-value="10"]')?.disabled,
          noStepDay: !document.getElementById('step-day-button'),
          pauseWidth: document.querySelector('[data-value="0"]')?.getBoundingClientRect().width,
          deleteUi: Boolean(document.getElementById('delete-save-modal') && window.desktopApi?.deleteLocalSave),
          dashboardClean: !document.getElementById('meet-resident-button') && !document.getElementById('citizen-search') && !document.getElementById('civic-intelligence-panel') && !document.getElementById('civic-group-list'),
          financeScrollable: getComputedStyle(document.querySelector('[data-menu-panel="finance"]')).overflowY === 'auto',
          electricityTools,
          plumbingTools,
          servicesLockedMessage,
          lowDensityTool,
          highDensityLocked,
          landOverview,
          landSectors,
          escapeOpensPause,
          escapeClosesPause,
          cityHallVisible,
          inspectActive,
          inspectClosesMenus,
          };
        })()
      `);

      const quitToMainMenu = await window.webContents.executeJavaScript(`
        (async () => {
          document.getElementById('exit-quit-button')?.click();
          await new Promise((resolve) => setTimeout(resolve, 150));
          return !document.getElementById('home-screen')?.classList.contains('hidden');
        })()
      `);

      const saveDeleteCheck = await window.webContents.executeJavaScript(`
        (async () => {
          await window.desktopApi.saveLocalSave(JSON.stringify({ version: 1, savedAt: new Date().toISOString(), world: { city: { name: 'Disposable Smoke City' }, stats: { population: 1 } } }), 3);
          const before = (await window.desktopApi.listLocalSaves()).find((save) => save.slot === 3)?.exists;
          await window.desktopApi.deleteLocalSave(3);
          const after = (await window.desktopApi.listLocalSaves()).find((save) => save.slot === 3)?.exists;
          return { before, after };
        })()
      `);

      const layoutChecks = [];
      const debuggerSession = window.webContents.debugger;
      debuggerSession.attach("1.3");
      for (const [width, height, deviceScaleFactor = 1] of [[1280, 800], [1366, 768], [1440, 900], [1600, 900], [1920, 1080], [1920, 1200], [2560, 1080], [2560, 1440], [3440, 1440], [3840, 2160], [1920, 1080, 2], [3840, 2160, 2]]) {
        await debuggerSession.sendCommand("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor,
          mobile: false,
          screenWidth: width,
          screenHeight: height,
        });
        // CDP viewport emulation does not consistently emit Chromium's native
        // resize event. Trigger the same layout path used by a real resize.
        await window.webContents.executeJavaScript("window.dispatchEvent(new Event('resize'))");
        await wait(260);
        layoutChecks.push(await window.webContents.executeJavaScript(`
          (() => {
            const viewport = { width: window.innerWidth, height: window.innerHeight };
            const box = (selector) => {
              const element = document.querySelector(selector);
              if (!element) return null;
              const rect = element.getBoundingClientRect();
              return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
            };
            const topbar = box('.topbar');
            const map = box('.map-frame');
            const dock = box('.simulation-dock');
            const sidebar = box('.sidebar.left');
            const stage = box('#game-stage');
            const canvas = document.getElementById('city-canvas');
            const expectedScale = Math.min(viewport.width / 1920, viewport.height / 1080);
            return {
              viewport,
              deviceScaleFactor: window.devicePixelRatio,
              documentFits: document.documentElement.scrollWidth <= viewport.width + 1 && document.documentElement.scrollHeight <= viewport.height + 1,
              topbarFits: Boolean(topbar && topbar.left >= 0 && topbar.right <= viewport.width + 1),
              mapFits: Boolean(map && map.left >= 0 && map.right <= viewport.width + 1 && map.bottom <= viewport.height + 1),
              dockFits: Boolean(dock && map && dock.left >= map.left && dock.right <= map.right && dock.bottom <= map.bottom),
              sidebarFits: Boolean(sidebar && sidebar.left >= 0 && sidebar.bottom <= viewport.height + 1),
              stageFits: Boolean(stage && Math.abs(stage.width / 1920 - expectedScale) < .004 && Math.abs(stage.height / 1080 - expectedScale) < .004),
              stage: stage ? { width: stage.width, height: stage.height, expectedScale } : null,
              internalCanvasCapped: Boolean(canvas && canvas.width <= 1920 && canvas.height <= 1080),
            };
          })()
        `));
      }
      await debuggerSession.sendCommand("Emulation.clearDeviceMetricsOverride");
      debuggerSession.detach();

      const severeConsole = consoleMessages.filter((entry) => entry.level <= 1);
      if (!initial.title || !initial.population || initial.saveSlots !== 4 || initial.launcherButtons !== 3 || !initial.developmentalRecord?.includes("Developmental Testing") || !initial.displaySettings || !initial.removedCivicWeb || !initial.removedLawmaking || initial.buildCategories !== 4 || !initial.noSafetyCategory || !initial.noDashboard || !initial.noUtilitiesPanel || !initial.noResidentDirectory || !initial.noUndoRoadControl || !initial.noFitCityControl || !initial.noSoundControl || !initial.removedFileControls || initial.menuButtons !== 5 || initial.firstMenu !== "inspect" || initial.oldMapModes !== 0 || !initial.noPageScroll) {
        throw new Error(`Initial UI state did not render expected simulator content: ${JSON.stringify({ initial, consoleMessages })}`);
      }
      if (!advanced.date || !advanced.naturalDate) {
        throw new Error(`Simulation top-line regression: ${JSON.stringify(advanced)}`);
      }
      if (featureCheck.fundsAfter === featureCheck.fundsBefore || featureCheck.activeLoans < 1 || featureCheck.zoom === "100%" || featureCheck.townName !== "Smoke Junction" || !featureCheck.dashboardClean || !featureCheck.financeScrollable || !featureCheck.cityHallVisible || !featureCheck.inspectActive || !featureCheck.inspectClosesMenus || featureCheck.electricityTools !== 3 || featureCheck.plumbingTools !== 2 || !featureCheck.servicesLockedMessage || !featureCheck.lowDensityTool || !featureCheck.highDensityLocked || !featureCheck.landOverview || featureCheck.landSectors < 1 || !featureCheck.escapeOpensPause || !featureCheck.escapeClosesPause || !quitToMainMenu || featureCheck.goals < 1 || featureCheck.goals > 3 || featureCheck.upgrades < 1 || featureCheck.upgrades > 4 || !featureCheck.growthFits || featureCheck.highSpeedWarningSeen || featureCheck.lockedTenSpeed || !featureCheck.noStepDay || featureCheck.pauseWidth < 50 || !featureCheck.deleteUi || !saveDeleteCheck.before || saveDeleteCheck.after) {
        throw new Error(`Feature regression: ${JSON.stringify({ featureCheck, saveDeleteCheck })}`);
      }
      if (severeConsole.length) {
        throw new Error(`Renderer logged severe console messages: ${severeConsole.map((entry) => entry.message).join(" | ")}`);
      }
      if (layoutChecks.some((check) => !check.documentFits || !check.topbarFits || !check.mapFits || !check.dockFits || !check.sidebarFits || !check.stageFits || !check.internalCanvasCapped)) {
        throw new Error(`Resolution layout regression: ${JSON.stringify(layoutChecks)}`);
      }

      console.log("Smoke test passed.");
      console.log(JSON.stringify({ initial, advanced, featureCheck, quitToMainMenu, saveDeleteCheck, layoutChecks }));
      app.exit(failed ? 1 : 0);
    } catch (error) {
      console.error("Smoke test failed:", error.message);
      app.exit(1);
    }
  });
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
