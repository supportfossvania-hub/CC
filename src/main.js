import { INITIAL_SEED, SAVE_KEY } from "./core/constants.js";
import { deserializeWorld, serializeWorld } from "./core/serialize.js";
import { appendOrthogonalTrace, buildAnchoredRoadPath } from "./core/gridPath.js";
import {
  applyToolToTile,
  applyToolStroke,
  buyCityUpgrade,
  claimMayorGoal,
  createFreshWorld,
  expandTownLimits,
  getExpansionCost,
  purchaseLandPlot,
  surveyLandSector,
  getToolCost,
  makeExtraLoanPayment,
  renameTown,
  setTaxPolicy,
  setUtilityRates,
  stepWorld,
  takeCityLoan,
} from "./sim/systems.js";
import { canBuyPlot, canSurveySector, getMapSectorSize, getPlotBounds, getSectorForPlot, isPlotOwned, isSectorSurveyed, ownedTileCount } from "./core/land.js";
import { buildRoleRequest, fallbackRoleResponse, isAcceptableRoleResponse } from "./sim/roleplay.js";
import { respondToCivicMandate } from "./sim/civicIntelligence.js";
import { getDevelopmentBrief } from "./sim/developmentBrief.js";
import { isGroundedResidentText } from "./sim/residentVoice.js";
import { createUi } from "./ui/panels.js";
import { createMapRenderer } from "./ui/renderer.js";

const dom = {
  gameStage: document.getElementById("game-stage"),
  toolGrid: document.getElementById("tool-grid"),
  buildCategories: document.getElementById("build-categories"),
  timeControls: document.getElementById("time-controls"),
  cityCanvas: document.getElementById("city-canvas"),
  tileInspector: document.getElementById("tile-inspector"),
  tileInspectorPanel: document.getElementById("tile-inspector-panel"),
  tileInspectorClose: document.getElementById("tile-inspector-close"),
  dateLabel: document.getElementById("date-label"),
  populationLabel: document.getElementById("population-label"),
  populationCapacityLabel: document.getElementById("population-capacity-label"),
  fundsLabel: document.getElementById("funds-label"),
  newGameButton: document.getElementById("new-game-button"),
  saveButton: document.getElementById("save-button"),
  loadButton: document.getElementById("load-button"),
  statusLine: document.getElementById("status-line"),
  townNameButton: document.getElementById("town-name-button"),
  townNameLabel: document.getElementById("town-name-label"),
  townWordmark: document.getElementById("town-wordmark"),
  townModal: document.getElementById("town-modal"),
  townForm: document.getElementById("town-form"),
  townNameInput: document.getElementById("town-name-input"),
  townSeedInput: document.getElementById("town-seed-input"),
  ruleInfiniteMoney: document.getElementById("rule-infinite-money"),
  ruleUnlockEverything: document.getElementById("rule-unlock-everything"),
  ruleLockResidents: document.getElementById("rule-lock-residents"),
  townCancelButton: document.getElementById("town-cancel-button"),
  generationModal: document.getElementById("generation-modal"),
  generationStatus: document.getElementById("generation-status"),
  gameMenu: document.getElementById("game-menu"),
  creditBadge: document.getElementById("credit-badge"),
  financeSummary: document.getElementById("finance-summary"),
  householdTaxInput: document.getElementById("household-tax-input"),
  householdTaxLabel: document.getElementById("household-tax-label"),
  businessTaxInput: document.getElementById("business-tax-input"),
  businessTaxLabel: document.getElementById("business-tax-label"),
  applyTaxButton: document.getElementById("apply-tax-button"),
  loanProducts: document.getElementById("loan-products"),
  activeLoans: document.getElementById("active-loans"),
  cityVitals: document.getElementById("city-vitals"),
  zoomInButton: document.getElementById("zoom-in-button"),
  zoomOutButton: document.getElementById("zoom-out-button"),
  zoomLabel: document.getElementById("zoom-label"),
  statusToast: document.getElementById("status-toast"),
  topReminder: document.getElementById("top-reminder"),
  homeScreen: document.getElementById("home-screen"),
  saveSlotList: document.getElementById("save-slot-list"),
  launcherMenu: document.getElementById("launcher-menu"),
  saveLibrary: document.getElementById("save-library"),
  launcherPlayButton: document.getElementById("launcher-play-button"),
  launcherSettingsButton: document.getElementById("launcher-settings-button"),
  launcherQuitButton: document.getElementById("launcher-quit-button"),
  saveLibraryBackButton: document.getElementById("save-library-back-button"),
  addSaveSlotButton: document.getElementById("add-save-slot-button"),
  developmentalRecord: document.getElementById("developmental-record"),
  settingsModal: document.getElementById("settings-modal"),
  settingsForm: document.getElementById("settings-form"),
  settingsCloseButton: document.getElementById("settings-close-button"),
  displayModeInput: document.getElementById("display-mode-input"),
  displayResolutionInput: document.getElementById("display-resolution-input"),
  tutorialEnabledInput: document.getElementById("tutorial-enabled-input"),
  expandTownButton: document.getElementById("expand-town-button"),
  expansionCostLabel: document.getElementById("expansion-cost-label"),
  landSummary: document.getElementById("land-summary"),
  landOverviewModal: document.getElementById("land-overview-modal"),
  landOverviewClose: document.getElementById("land-overview-close"),
  landOverviewGrid: document.getElementById("land-overview-grid"),
  landOverviewDetail: document.getElementById("land-overview-detail"),
  homeButton: document.getElementById("home-button"),
  exitMenuModal: document.getElementById("exit-menu-modal"),
  exitResumeButton: document.getElementById("exit-resume-button"),
  exitSettingsButton: document.getElementById("exit-settings-button"),
  exitQuitButton: document.getElementById("exit-quit-button"),
  cityPolicyControls: document.getElementById("city-policy-controls"),
  localAiStatus: document.getElementById("local-ai-status"),
  civicGroupList: document.getElementById("civic-group-list"),
  civicIntelligencePanel: document.getElementById("civic-intelligence-panel"),
  roleModal: document.getElementById("role-modal"),
  roleForm: document.getElementById("role-form"),
  roleTypeLabel: document.getElementById("role-type-label"),
  roleNameLabel: document.getElementById("role-name-label"),
  roleTranscript: document.getElementById("role-transcript"),
  roleQuestionInput: document.getElementById("role-question-input"),
  roleAskButton: document.getElementById("role-ask-button"),
  roleCloseButton: document.getElementById("role-close-button"),
  publicCommentPopup: document.getElementById("public-comment-popup"),
  publicCommentAuthor: document.getElementById("public-comment-author"),
  publicCommentText: document.getElementById("public-comment-text"),
  goalList: document.getElementById("goal-list"),
  upgradeList: document.getElementById("upgrade-list"),
  rankBadge: document.getElementById("rank-badge"),
  incomeRateLabel: document.getElementById("income-rate-label"),
  meetResidentButton: document.getElementById("meet-resident-button"),
  speedWarningModal: document.getElementById("speed-warning-modal"),
  speedWarningCancelButton: document.getElementById("speed-warning-cancel-button"),
  speedWarningConfirmButton: document.getElementById("speed-warning-confirm-button"),
  deleteSaveModal: document.getElementById("delete-save-modal"),
  deleteSaveCopy: document.getElementById("delete-save-copy"),
  deleteSaveCancelButton: document.getElementById("delete-save-cancel-button"),
  deleteSaveConfirmButton: document.getElementById("delete-save-confirm-button"),
};

const state = {
  world: createFreshWorld(INITIAL_SEED),
  statusLine: "Fresh city created.",
  activeSlot: 1,
  homeOpen: true,
  saveSlots: [],
  localAi: { available: false, checked: false },
  activeRole: null,
  soundEnabled: true,
  pendingSpeed: null,
  speedBeforeWarning: null,
  pendingDeleteSlot: null,
  reminderTimeout: null,
  buildCategory: "zoning",
  creatingTown: false,
  pendingTownSeed: null,
  developmentalRecord: null,
};

const renderer = createMapRenderer(dom.cityCanvas, state);
const actions = createActions();
let ui = createUi(dom, state, actions);
let lastFrameTime = performance.now();
let accumulator = 0;

bindCanvasInteractions();
disableAccidentalTextSelection();
bindLauncher();
bindExitMenu();
bindLandOverview();
scaleGameStage();
window.addEventListener("resize", scaleGameStage);
window.addEventListener("beforeunload", () => {
  if (!state.homeOpen && window.desktopApi?.finalSave) window.desktopApi.finalSave(serializeWorld(state.world), state.activeSlot);
});
requestAnimationFrame(frame);
renderAll();
updateZoomLabel();
refreshSaveSlots().then(ensureDevelopmentalTestingSave);
refreshLocalAiStatus();
setInterval(() => actions.autosave(), 30000);

function createActions() {
  return {
    selectTool(tool) {
      state.world.selectedTool = tool;
      renderAll();
    },
    showUnlockReminder(requirement) {
      dom.topReminder.textContent = requirement;
      dom.topReminder.classList.remove("hidden");
      clearTimeout(state.reminderTimeout);
      state.reminderTimeout = setTimeout(() => dom.topReminder.classList.add("hidden"), 2800);
    },
    openInspect() {
      state.world.selectedTool = "inspect";
      state.world.infoView = "normal";
      state.statusLine = "Inspection mode active. Click any site or building for its report.";
      renderAll();
    },
    setBuildCategory(category) {
      state.buildCategory = category;
      state.world.selectedTool = "inspect";
      state.world.infoView = ({ zoning: "zoning", electricity: "electricity", plumbing: "plumbing" })[category] ?? "normal";
      renderAll();
    },
    setMainPanel(panel) {
      state.world.infoView = panel === "build"
        ? ({ zoning: "zoning", electricity: "electricity", plumbing: "plumbing" })[state.buildCategory] ?? "normal"
        : "normal";
      renderAll();
    },
    setSpeed(speed) {
      const definition = [{ id: 2, population: 75 }, { id: 5, population: 350 }, { id: 10, population: 1000 }].find((entry) => entry.id === speed);
      if (definition && state.world.stats.population < definition.population) {
        actions.showUnlockReminder(`You need at least ${definition.population.toLocaleString()} residents for ${speed} speed.`);
        return;
      }
      if (speed > 2 && localStorage.getItem("city-life-high-speed-warning-seen") !== "1") {
        state.pendingSpeed = speed;
        state.speedBeforeWarning = state.world.speed;
        state.world.speed = 0;
        dom.speedWarningModal.classList.remove("hidden");
        renderAll();
        return;
      }
      state.world.speed = speed;
      renderAll();
    },
    confirmHighSpeed() {
      localStorage.setItem("city-life-high-speed-warning-seen", "1");
      state.world.speed = state.pendingSpeed ?? state.world.speed;
      state.pendingSpeed = null;
      state.speedBeforeWarning = null;
      dom.speedWarningModal.classList.add("hidden");
      renderAll();
    },
    cancelHighSpeed() {
      state.world.speed = state.speedBeforeWarning ?? state.world.speed;
      state.pendingSpeed = null;
      state.speedBeforeWarning = null;
      dom.speedWarningModal.classList.add("hidden");
      renderAll();
    },
    newGame() {
      state.creatingTown = true;
      state.pendingTownSeed = randomWorldSeed();
      actions.openTownNaming();
    },
    async save() {
      const payload = serializeWorld(state.world);
      if (state.activeSlot === "developmental-testing" && window.desktopApi?.saveDevelopmentalRecord) {
        await window.desktopApi.saveDevelopmentalRecord(payload);
        state.statusLine = "Saved Developmental Testing.";
      } else if (window.desktopApi?.saveLocalSave) {
        await window.desktopApi.saveLocalSave(payload, state.activeSlot);
        state.statusLine = `Saved ${state.world.city.name} to city file ${state.activeSlot}.`;
      } else {
        localStorage.setItem(`${SAVE_KEY}-slot-${state.activeSlot}`, payload);
        state.statusLine = `Saved to city file ${state.activeSlot}.`;
      }
      refreshSaveSlots();
      renderAll();
    },
    async autosave() {
      if (state.homeOpen) return;
      const payload = serializeWorld(state.world);
      if (state.activeSlot === "developmental-testing" && window.desktopApi?.saveDevelopmentalRecord) await window.desktopApi.saveDevelopmentalRecord(payload);
      else if (window.desktopApi?.saveLocalSave) await window.desktopApi.saveLocalSave(payload, state.activeSlot);
      else localStorage.setItem(`${SAVE_KEY}-slot-${state.activeSlot}`, payload);
      dom.statusToast.textContent = "City autosaved";
    },
    async load() {
      const raw = window.desktopApi?.loadLocalSave
        ? await window.desktopApi.loadLocalSave(state.activeSlot)
        : localStorage.getItem(`${SAVE_KEY}-slot-${state.activeSlot}`);
      if (!raw) {
        state.statusLine = "No local save found.";
        renderAll();
        return;
      }
      state.world = deserializeWorld(raw);
      state.world.infoView = "zoning";
      state.creatingTown = false;
      state.statusLine = "Loaded saved city.";
      closeHome();
      renderer.resetView();
      renderAll();
    },
    async openDevelopmentalTesting() {
      const raw = await window.desktopApi?.loadDevelopmentalRecord?.();
      if (!raw) {
        state.statusLine = "Developmental Testing is not available yet.";
        renderAll();
        return;
      }
      state.world = deserializeWorld(raw);
      state.activeSlot = "developmental-testing";
      state.creatingTown = false;
      state.statusLine = "Loaded Developmental Testing with civic unlocks granted.";
      closeHome();
      renderer.resetView();
      renderAll();
    },
    selectCitizen(citizenId) {
      state.world.selectedEntity = { type: "citizen", id: citizenId };
      actions.openRole("citizen", citizenId);
    },
    renameTown(name) {
      // New files are not materialised until their charter name is accepted.
      // This preserves the launcher behind the prompt and avoids orphan saves.
      if (state.creatingTown) {
        const rawSeed = dom.townSeedInput.value.trim();
        const enteredSeed = Number(rawSeed);
        if (rawSeed && (!Number.isSafeInteger(enteredSeed) || enteredSeed < 0 || enteredSeed > 0xffffffff)) {
          state.statusLine = "World seed must be a whole number from 0 to 4,294,967,295.";
          renderAll();
          return false;
        }
        const seed = rawSeed ? enteredSeed : (state.pendingTownSeed ?? INITIAL_SEED);
        const candidate = createFreshWorld(seed);
        candidate.settings = {
          ...candidate.settings,
          infiniteMoney: dom.ruleInfiniteMoney.checked,
          unlockEverything: dom.ruleUnlockEverything.checked,
          lockResidentMoveOuts: dom.ruleLockResidents.checked,
        };
        const outcome = renameTown(candidate, name);
        state.statusLine = outcome.message;
        if (!outcome.changed) {
          renderAll();
          return false;
        }
        dom.townModal.classList.add("hidden");
        dom.generationStatus.textContent = `Surveying terrain, water, and starter access for ${candidate.city.name}.`;
        dom.generationModal.classList.remove("hidden");
        window.setTimeout(async () => {
          state.world = candidate;
          state.world.infoView = "zoning";
          state.creatingTown = false;
          state.pendingTownSeed = null;
          renderer.resetView();
          closeHome();
          dom.generationModal.classList.add("hidden");
          state.statusLine = `${candidate.city.name} has been surveyed. Connect a combined main to the lakeshore.`;
          await actions.save();
          renderAll();
        }, 850);
        return true;
      }
      const outcome = renameTown(state.world, name);
      state.statusLine = outcome.message;
      if (outcome.changed) {
        state.creatingTown = false;
        dom.townModal.classList.add("hidden");
      }
      renderAll();
      return outcome.changed;
    },
    openTownNaming() {
      // A newly created city has no public name until the player supplies one.
      // Do not expose the deterministic internal name as a repeated placeholder.
      dom.townNameInput.value = state.creatingTown ? "" : state.world.city.name;
      dom.townSeedInput.value = state.creatingTown ? String(state.pendingTownSeed ?? INITIAL_SEED) : String(state.world.seed ?? INITIAL_SEED);
      dom.townSeedInput.disabled = !state.creatingTown;
      dom.ruleInfiniteMoney.checked = false;
      dom.ruleUnlockEverything.checked = false;
      dom.ruleLockResidents.checked = false;
      dom.townModal.classList.remove("hidden");
      requestAnimationFrame(() => dom.townNameInput.select());
    },
    setTaxes(householdRate, businessRate) {
      const outcome = setTaxPolicy(state.world, householdRate, businessRate);
      state.statusLine = outcome.message;
      renderAll();
    },
    setUtilityRates(power, water, sewage) {
      const outcome = setUtilityRates(state.world, power, water, sewage);
      state.statusLine = outcome.message;
      renderAll();
    },
    takeLoan(productId) {
      const outcome = takeCityLoan(state.world, productId);
      state.statusLine = outcome.message;
      renderAll();
    },
    repayLoan(loanId) {
      const outcome = makeExtraLoanPayment(state.world, loanId);
      state.statusLine = outcome.message;
      renderAll();
    },
    openLandOverview() {
      renderLandOverview();
      dom.landOverviewModal.classList.remove("hidden");
    },
    expandTown() {
      // Compatibility call kept for older UI paths; interactive play always
      // goes through the overview rather than buying an unseen rectangle.
      const outcome = expandTownLimits(state.world);
      state.statusLine = outcome.message;
      renderAll();
    },
    claimGoal(goalId) {
      const outcome = claimMayorGoal(state.world, goalId);
      state.statusLine = outcome.message;
      if (outcome.changed) {
        pulseReward();
        playGameSound("reward");
      }
      renderAll();
    },
    buyUpgrade(upgradeId) {
      const outcome = buyCityUpgrade(state.world, upgradeId);
      state.statusLine = outcome.message;
      renderAll();
    },
    async saveAndHome() {
      await actions.save();
      openHome();
      await refreshSaveSlots();
    },
    requestDeleteSave(slot) {
      const save = state.saveSlots.find((candidate) => candidate.slot === slot);
      if (!save?.exists) return;
      state.pendingDeleteSlot = slot;
      dom.deleteSaveCopy.textContent = `Delete ${save.townName || `city file ${slot}`} from file ${slot}? This cannot be undone.`;
      dom.deleteSaveModal.classList.remove("hidden");
    },
    cancelDeleteSave() {
      state.pendingDeleteSlot = null;
      dom.deleteSaveModal.classList.add("hidden");
    },
    async confirmDeleteSave() {
      const slot = state.pendingDeleteSlot;
      if (!slot) return;
      if (window.desktopApi?.deleteLocalSave) await window.desktopApi.deleteLocalSave(slot);
      else localStorage.removeItem(`${SAVE_KEY}-slot-${slot}`);
      state.pendingDeleteSlot = null;
      dom.deleteSaveModal.classList.add("hidden");
      state.statusLine = `City file ${slot} deleted.`;
      await refreshSaveSlots();
      renderAll();
    },
    respondToMandate(response) {
      const outcome = respondToCivicMandate(state.world, response);
      state.statusLine = outcome.message;
      if (outcome.changed) {
        showPublicComment("Resident Assembly", outcome.message);
        if (outcome.cost) playGameSound("tax");
      }
      renderAll();
    },
    openRole(type, id) {
      try {
        const request = buildRoleRequest(state.world, type, id, "What's wrong with this town?");
        state.activeRole = { type, id };
        dom.roleTypeLabel.textContent = request.role;
        dom.roleNameLabel.textContent = request.name;
        dom.roleTranscript.textContent = fallbackRoleResponse(state.world, request);
        dom.roleQuestionInput.value = "";
        dom.roleModal.classList.remove("hidden");
        requestAnimationFrame(() => dom.roleQuestionInput.focus());
      } catch (error) {
        state.statusLine = error.message;
        renderAll();
      }
    },
    async askRole(question) {
      if (!state.activeRole) return;
      const request = buildRoleRequest(state.world, state.activeRole.type, state.activeRole.id, question);
      const fallback = fallbackRoleResponse(state.world, request);
      dom.roleAskButton.disabled = true;
      dom.roleAskButton.textContent = state.localAi.available ? "Thinking locally…" : "Responding…";
      let text = fallback;
      if (state.localAi.available && window.desktopApi?.generateRoleDialogue) {
        const response = await window.desktopApi.generateRoleDialogue(request.prompt, state.world.seed + state.world.day);
        const citizen = state.activeRole.type === "citizen" ? state.world.citizens[state.activeRole.id] : null;
        if (response?.ok && isAcceptableRoleResponse(response.text) && (!citizen || isGroundedResidentText(state.world, citizen, response.text))) text = response.text.trim().slice(0, 1200);
      }
      dom.roleTranscript.textContent = text;
      dom.roleAskButton.disabled = false;
      dom.roleAskButton.textContent = "Ask";
    },
  };
}

function pulseReward() {
  const pill = dom.fundsLabel.closest(".funds-pill");
  pill?.classList.remove("reward-burst");
  requestAnimationFrame(() => pill?.classList.add("reward-burst"));
  setTimeout(() => pill?.classList.remove("reward-burst"), 900);
}

let audioContext = null;

function playGameSound(kind) {
  if (!state.soundEnabled) return;
  try {
    audioContext ??= new AudioContext();
    const now = audioContext.currentTime;
    const notes = kind === "reward" ? [523, 659, 784] : kind === "tax" ? [440, 660] : [520];
    notes.forEach((frequency, index) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, now + index * .07);
      gain.gain.exponentialRampToValueAtTime(.055, now + index * .07 + .012);
      gain.gain.exponentialRampToValueAtTime(.0001, now + index * .07 + .14);
      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start(now + index * .07);
      oscillator.stop(now + index * .07 + .16);
    });
  } catch {
    state.soundEnabled = false;
  }
}

function bindCanvasInteractions() {
  let gesture = null;
  dom.cityCanvas.addEventListener("pointerdown", (event) => {
    dom.cityCanvas.setPointerCapture(event.pointerId);
    const tile = renderer.eventToTile(event);
    const tool = state.world.selectedTool;
    const paintTool = ["road", "residentialLow", "residentialHigh", "commercial", "industrial", "powerLine", "undergroundCable", "pipe", "bulldoze", "bulldozePower", "bulldozePipe"].includes(tool);
    if (event.button === 1 || event.button === 2 || tool === "inspect") {
      gesture = { mode: "pan", button: event.button, startTile: tile };
      renderer.beginPan(event);
      return;
    }
    gesture = { mode: paintTool ? "paint" : "place", lastTile: tile, anchor: tile, path: [tile], axis: null };
    state.world.dragPreview = [tile];
    renderer.render();
  });
  dom.cityCanvas.addEventListener("pointermove", (event) => {
    if (gesture?.mode === "pan") {
      renderer.panTo(event);
      return;
    }
    if (gesture?.mode === "paint") {
      const tile = renderer.eventToTile(event);
      if (tile.x === gesture.lastTile.x && tile.y === gesture.lastTile.y) return;
      if (state.world.selectedTool === "road" && event.shiftKey && !gesture.axis) {
        const dx = tile.x - gesture.anchor.x;
        const dy = tile.y - gesture.anchor.y;
        if (Math.abs(dx) + Math.abs(dy) >= 2) gesture.axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
      }
      const traced = state.world.selectedTool === "road"
        ? buildAnchoredRoadPath(gesture.anchor, tile, { shift: event.shiftKey, lockedAxis: event.shiftKey ? gesture.axis : null })
        : appendOrthogonalTrace(gesture.path, tile, gesture.axis);
      gesture.path = traced.path;
      gesture.axis = traced.axis;
      gesture.lastTile = tile;
      state.world.dragPreview = gesture.path;
      if (state.world.selectedTool === "road") {
        const unbuilt = gesture.path.filter((point) => state.world.map.tiles[point.y]?.[point.x]?.zone !== "road").length;
        dom.statusToast.textContent = `Road preview • ${unbuilt} tile${unbuilt === 1 ? "" : "s"} • ${(unbuilt * getToolCost(state.world, "road")).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}${event.shiftKey ? " • Shift locked" : ""}`;
      }
      renderer.render();
      return;
    }
    state.world.hoveredTile = renderer.eventToTile(event);
    renderer.render();
  });
  dom.cityCanvas.addEventListener("pointerup", (event) => {
    if (!gesture) return;
    if (gesture.mode === "pan") {
      const moved = renderer.endPan();
      if (!moved && gesture.button === 0) inspectTile(renderer.eventToTile(event));
    } else if (gesture.mode === "paint") {
      const outcome = applyToolStroke(state.world, state.world.dragPreview ?? [], state.world.selectedTool);
      state.statusLine = outcome.message;
    } else {
      const tile = renderer.eventToTile(event);
      const outcome = applyToolToTile(state.world, tile.x, tile.y, state.world.selectedTool);
      state.statusLine = outcome.message;
    }
    state.world.dragPreview = null;
    gesture = null;
    renderAll();
  });
  dom.cityCanvas.addEventListener("pointercancel", () => {
    if (gesture?.mode === "pan") renderer.endPan();
    state.world.dragPreview = null;
    gesture = null;
    renderer.render();
  });
  dom.cityCanvas.addEventListener("contextmenu", (event) => event.preventDefault());
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !gesture) return;
    if (gesture.mode === "pan") renderer.endPan();
    state.world.dragPreview = null;
    gesture = null;
    state.statusLine = "Construction cancelled.";
    renderAll();
  });
  dom.cityCanvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    renderer.zoomBy(event.deltaY < 0 ? 1.18 : 0.85, event);
    updateZoomLabel();
  }, { passive: false });
  dom.cityCanvas.addEventListener("mousemove", (event) => {
    if (!event.buttons) state.world.hoveredTile = renderer.eventToTile(event);
  });
  dom.cityCanvas.addEventListener("mouseleave", () => {
    state.world.hoveredTile = null;
    renderer.render();
  });
  function inspectTile({ x, y }) {
    state.world.selectedTile = { x, y };
    const tile = state.world.map.tiles[y]?.[x];
    if (tile?.buildingId) {
      state.world.selectedEntity = { type: "building", id: tile.buildingId };
    } else {
      state.world.selectedEntity = null;
    }
    state.statusLine = `Inspecting tile ${x}, ${y}.`;
    renderAll();
    enrichInspectionReport(tile);
  }
  dom.zoomInButton.addEventListener("click", () => { renderer.zoomBy(1.25); updateZoomLabel(); });
  dom.zoomOutButton.addEventListener("click", () => { renderer.zoomBy(0.8); updateZoomLabel(); });
}

function updateZoomLabel() {
  dom.zoomLabel.textContent = `${Math.round(renderer.getZoom() * 100)}%`;
}

function scaleGameStage() {
  // The simulation UI is designed at one deterministic 1080p coordinate space.
  // Scale it uniformly for every monitor, leaving deliberate letterboxing rather
  // than distorting buttons, map tiles, or pixel-art buildings.
  const scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
  const width = 1920 * scale;
  const height = 1080 * scale;
  dom.gameStage.style.transform = `translate(${Math.round((window.innerWidth - width) / 2)}px, ${Math.round((window.innerHeight - height) / 2)}px) scale(${scale})`;
  renderer.render();
}

function disableAccidentalTextSelection() {
  document.addEventListener("dblclick", (event) => {
    if (!event.target.closest("input, textarea")) event.preventDefault();
  });
  document.addEventListener("dragstart", (event) => {
    if (!event.target.closest("input, textarea")) event.preventDefault();
  });
}

function frame(now) {
  const delta = now - lastFrameTime;
  lastFrameTime = now;
  accumulator += delta;
  const stepMs = simulationStepMsForSpeed(state.world.speed);
  let advanced = false;
  while (accumulator >= stepMs) {
    accumulator -= stepMs;
    if (!state.homeOpen && state.world.speed > 0) {
      const previousMonth = Math.floor((state.world.day - 1) / 30);
      stepWorld(state.world, 1 / 1440);
      const currentMonth = Math.floor((state.world.day - 1) / 30);
      if (currentMonth !== previousMonth && state.world.city.lastMonthRevenue > 0) playGameSound("tax");
      advanced = true;
    }
  }
  if (advanced) renderAll();
  const mapActive = !state.homeOpen && state.world.speed > 0;
  if (mapActive) {
    renderer.advanceTraffic(Math.min(delta, 100) / 1000 * trafficAnimationFactor(state.world.speed));
    renderer.render();
  }
  requestAnimationFrame(frame);
}

function simulationStepMsForSpeed(speed) {
  const baseMinuteMs = 3000;
  return baseMinuteMs / Math.max(1, speed);
}

function trafficAnimationFactor(speed) {
  return ({ 1: 1, 2: 1.5, 5: 2, 10: 2.75 })[speed] ?? 0;
}

async function refreshSaveSlots() {
  if (window.desktopApi?.listLocalSaves) {
    state.saveSlots = await window.desktopApi.listLocalSaves();
  } else {
    const slotCount = Math.max(4, Number(localStorage.getItem("civic-consequences-save-slot-count")) || 4);
    state.saveSlots = Array.from({ length: slotCount }, (_, index) => index + 1).map((slot) => {
      const raw = localStorage.getItem(`${SAVE_KEY}-slot-${slot}`);
      if (!raw) return { slot, exists: false };
      try {
        const parsed = JSON.parse(raw);
        return { slot, exists: true, townName: parsed.world?.city?.name, population: parsed.world?.stats?.population, funds: parsed.world?.city?.funds, savedAt: parsed.savedAt };
      } catch {
        return { slot, exists: false };
      }
    });
  }
  state.developmentalRecord = window.desktopApi?.getDevelopmentalRecord
    ? await window.desktopApi.getDevelopmentalRecord()
    : { id: "developmental-testing", townName: "Developmental Testing", reserved: true, exists: false };
  renderSaveSlots();
}

function showPublicComment(author, text) {
  dom.publicCommentAuthor.textContent = `${author} commented`;
  dom.publicCommentText.textContent = text;
  dom.publicCommentPopup.classList.remove("hidden");
  clearTimeout(showPublicComment.timeout);
  showPublicComment.timeout = setTimeout(() => dom.publicCommentPopup.classList.add("hidden"), 6500);
}

function renderSaveSlots() {
  dom.saveSlotList.innerHTML = state.saveSlots.map((save) => `
    <div class="save-slot-row ${save.exists ? "occupied" : "empty-slot"}">
      <button class="save-slot" data-save-slot="${save.slot}">
        <span class="slot-number">FILE ${save.slot}</span>
        <strong>${save.exists ? escapeText(save.townName || "Unnamed Town") : "Empty City File"}</strong>
        <small>${save.exists ? `${Number(save.population || 0).toLocaleString()} citizens • ${formatSlotMoney(save.funds)}` : "Begin with $400,000 and one street"}</small>
      </button>
      ${save.exists ? `<button class="delete-save-button" data-delete-save="${save.slot}" aria-label="Delete ${escapeText(save.townName || `city file ${save.slot}`)}">Delete</button>` : ""}
    </div>
  `).join("");
  const allVisibleSlotsFilled = state.saveSlots.length >= 4 && state.saveSlots.every((save) => save.exists);
  dom.addSaveSlotButton.classList.toggle("hidden", !allVisibleSlotsFilled);
  const developmentalPopulation = Number(state.developmentalRecord?.population || 0);
  const developmentalStatus = developmentalPopulation >= 2500 ? "civic unlocks granted" : "reserved test city • no grants enabled";
  dom.developmentalRecord.innerHTML = `<button class="developmental-save ${state.developmentalRecord?.exists ? "ready" : ""}" data-developmental-record="true"><span>DEVELOPMENT</span><strong>Developmental Testing</strong><small>${state.developmentalRecord?.exists ? `${developmentalPopulation.toLocaleString()} citizens • ${developmentalStatus}` : "Reserved test city • no grants enabled"}</small></button>`;
  dom.saveSlotList.querySelectorAll("[data-save-slot]").forEach((button) => {
    button.addEventListener("click", async () => {
      const slot = Number(button.dataset.saveSlot);
      const save = state.saveSlots.find((candidate) => candidate.slot === slot);
      state.activeSlot = slot;
      if (save?.exists) {
        await actions.load();
      } else {
        actions.newGame();
      }
    });
  });
  dom.saveSlotList.querySelectorAll("[data-delete-save]").forEach((button) => {
    button.addEventListener("click", () => actions.requestDeleteSave(Number(button.dataset.deleteSave)));
  });
  dom.developmentalRecord.querySelector("[data-developmental-record]")?.addEventListener("click", () => actions.openDevelopmentalTesting());
}

function bindLauncher() {
  dom.launcherPlayButton.addEventListener("click", () => {
    dom.launcherMenu.classList.add("hidden");
    dom.saveLibrary.classList.remove("hidden");
  });
  dom.saveLibraryBackButton.addEventListener("click", () => {
    dom.saveLibrary.classList.add("hidden");
    dom.launcherMenu.classList.remove("hidden");
  });
  dom.launcherSettingsButton.addEventListener("click", openSettings);
  dom.launcherQuitButton.addEventListener("click", () => window.desktopApi?.quitGame?.());
  dom.settingsCloseButton.addEventListener("click", () => dom.settingsModal.classList.add("hidden"));
  dom.settingsModal.addEventListener("click", (event) => { if (event.target === dom.settingsModal) dom.settingsModal.classList.add("hidden"); });
  dom.settingsForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const [width, height] = dom.displayResolutionInput.value.split("x").map(Number);
    localStorage.setItem("civic-consequences-tutorials", dom.tutorialEnabledInput.checked ? "on" : "off");
    await window.desktopApi?.applyDisplaySettings?.({ mode: dom.displayModeInput.value, width, height });
    dom.settingsModal.classList.add("hidden");
  });
  dom.addSaveSlotButton.addEventListener("click", async () => {
    if (window.desktopApi?.addLocalSaveSlot) await window.desktopApi.addLocalSaveSlot();
    else localStorage.setItem("civic-consequences-save-slot-count", String(state.saveSlots.length + 1));
    await refreshSaveSlots();
  });
}

async function openSettings() {
  const settings = await window.desktopApi?.getDisplaySettings?.() ?? { mode: "fullscreen", width: 1600, height: 980 };
  dom.displayModeInput.value = settings.mode;
  dom.displayResolutionInput.value = `${settings.width}x${settings.height}`;
  dom.tutorialEnabledInput.checked = localStorage.getItem("civic-consequences-tutorials") !== "off";
  dom.settingsModal.classList.remove("hidden");
}

function bindExitMenu() {
  dom.exitResumeButton.addEventListener("click", () => dom.exitMenuModal.classList.add("hidden"));
  dom.exitSettingsButton.addEventListener("click", async () => {
    dom.exitMenuModal.classList.add("hidden");
    await openSettings();
  });
  dom.exitQuitButton.addEventListener("click", async () => {
    dom.exitMenuModal.classList.add("hidden");
    await actions.saveAndHome();
  });
  dom.exitMenuModal.addEventListener("click", (event) => {
    if (event.target === dom.exitMenuModal) dom.exitMenuModal.classList.add("hidden");
  });
  document.addEventListener("keydown", (event) => {
    const isEditing = event.target instanceof Element && event.target.closest("input, textarea, select");
    // The visible launcher is authoritative here. A save can finish loading
    // between frames, so a stale state flag must not swallow Escape in-game.
    const launcherVisible = !dom.homeScreen.classList.contains("hidden");
    if (event.key !== "Escape" || launcherVisible || isEditing) return;
    event.preventDefault();
    dom.exitMenuModal.classList.toggle("hidden");
  });
}

function bindLandOverview() {
  dom.landOverviewClose.addEventListener("click", () => dom.landOverviewModal.classList.add("hidden"));
  dom.landOverviewModal.addEventListener("click", (event) => {
    if (event.target === dom.landOverviewModal) dom.landOverviewModal.classList.add("hidden");
  });
}

function renderLandOverview() {
  const map = state.world.map;
  const dimensions = getMapSectorSize(map);
  dom.landOverviewGrid.style.gridTemplateColumns = `repeat(${dimensions.width}, minmax(0, 1fr))`;
  dom.landOverviewGrid.innerHTML = "";
  for (let sectorY = 0; sectorY < dimensions.height; sectorY += 1) {
    for (let sectorX = 0; sectorX < dimensions.width; sectorX += 1) {
      const sector = document.createElement("section");
      const surveyed = isSectorSurveyed(map, sectorX, sectorY);
      const canSurvey = canSurveySector(map, sectorX, sectorY);
      sector.className = `land-sector ${surveyed ? "surveyed" : canSurvey ? "available" : "locked"}`;
      const heading = document.createElement("button");
      heading.className = "land-sector-heading";
      heading.textContent = surveyed ? `District ${sectorX + 1}-${sectorY + 1}` : canSurvey ? "Survey adjacent district" : "Unreached district";
      heading.disabled = !canSurvey;
      heading.addEventListener("click", () => {
        const outcome = surveyLandSector(state.world, sectorX, sectorY);
        state.statusLine = outcome.message;
        renderLandOverview();
        renderAll();
      });
      sector.append(heading);
      const plots = document.createElement("div");
      plots.className = "land-plot-grid";
      const startPlotX = sectorX * map.land.sectorPlots;
      const startPlotY = sectorY * map.land.sectorPlots;
      for (let plotY = startPlotY; plotY < Math.min(startPlotY + map.land.sectorPlots, Math.ceil(map.height / map.land.plotTiles)); plotY += 1) {
        for (let plotX = startPlotX; plotX < Math.min(startPlotX + map.land.sectorPlots, Math.ceil(map.width / map.land.plotTiles)); plotX += 1) {
          const plot = document.createElement("button");
          const owned = isPlotOwned(map, plotX, plotY);
          const purchasable = canBuyPlot(map, plotX, plotY);
          plot.className = `land-plot ${owned ? "owned" : purchasable ? "available" : "locked"}`;
          plot.disabled = owned || !purchasable;
          const bounds = getPlotBounds(map, plotX, plotY);
          plot.title = owned ? "Town-owned plot" : purchasable ? `Acquire ${bounds.minX}-${bounds.maxX}, ${bounds.minY}-${bounds.maxY}` : "Requires an adjacent owned plot";
          plot.addEventListener("click", () => {
            const outcome = purchaseLandPlot(state.world, plotX, plotY);
            state.statusLine = outcome.message;
            renderLandOverview();
            renderAll();
          });
          plots.append(plot);
        }
      }
      sector.append(plots);
      dom.landOverviewGrid.append(sector);
    }
  }
  dom.landOverviewDetail.textContent = `${ownedTileCount(map).toLocaleString()} owned tiles. Next plot: ${getExpansionCost(state.world).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}. Surveying only makes a district available; it does not grant land.`;
}

async function ensureDevelopmentalTestingSave() {
  if (state.developmentalRecord?.exists || !window.desktopApi?.saveDevelopmentalRecord) return;
  const testingWorld = createFreshWorld(INITIAL_SEED + 909);
  renameTown(testingWorld, "Developmental Testing");
  await window.desktopApi.saveDevelopmentalRecord(serializeWorld(testingWorld));
  await refreshSaveSlots();
}

function closeHome() {
  state.homeOpen = false;
  dom.gameStage.classList.remove("home-open");
  dom.homeScreen.classList.add("hidden");
}

function openHome() {
  state.homeOpen = true;
  dom.gameStage.classList.add("home-open");
  dom.homeScreen.classList.remove("hidden");
}

function randomWorldSeed() {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0];
}

function formatSlotMoney(value) {
  return Number(value || 0).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

function escapeText(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]);
}

function renderAll() {
  renderer.render();
  ui.render();
  publishDiscordPresence();
}

function publishDiscordPresence() {
  if (!window.desktopApi?.updateDiscordPresence) return;
  if (state.homeOpen) {
    window.desktopApi.updateDiscordPresence({ homeOpen: true });
    return;
  }
  window.desktopApi.updateDiscordPresence({
    homeOpen: false,
    townName: state.world?.city?.name,
    population: state.world?.stats?.population,
    paused: state.world?.speed === 0,
  });
}
