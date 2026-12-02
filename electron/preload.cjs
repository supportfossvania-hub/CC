const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopApi", {
  saveLocalSave(content, slot = 1) {
    return ipcRenderer.invoke("save-local-save", content, slot);
  },
  finalSave(content, slot = 1) {
    return ipcRenderer.sendSync("final-save", content, slot);
  },
  loadLocalSave(slot = 1) {
    return ipcRenderer.invoke("load-local-save", slot);
  },
  listLocalSaves() {
    return ipcRenderer.invoke("list-local-saves");
  },
  deleteLocalSave(slot = 1) {
    return ipcRenderer.invoke("delete-local-save", slot);
  },
  addLocalSaveSlot() {
    return ipcRenderer.invoke("add-local-save-slot");
  },
  getDevelopmentalRecord() {
    return ipcRenderer.invoke("get-developmental-record");
  },
  saveDevelopmentalRecord(content) {
    return ipcRenderer.invoke("save-developmental-record", content);
  },
  loadDevelopmentalRecord() {
    return ipcRenderer.invoke("load-developmental-record");
  },
  getDisplaySettings() {
    return ipcRenderer.invoke("get-display-settings");
  },
  applyDisplaySettings(settings) {
    return ipcRenderer.invoke("apply-display-settings", settings);
  },
  quitGame() {
    return ipcRenderer.invoke("quit-game");
  },
  updateDiscordPresence(presence) {
    ipcRenderer.send("update-discord-presence", presence);
  },
  localAiStatus() {
    return ipcRenderer.invoke("local-ai-status");
  },
  generateRoleDialogue(prompt, seed) {
    return ipcRenderer.invoke("generate-role-dialogue", prompt, seed);
  },
});
