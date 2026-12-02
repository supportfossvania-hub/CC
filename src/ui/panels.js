import { CITY_UPGRADES, LOAN_PRODUCTS, MAYOR_GOALS, START_YEAR, TIME_SPEEDS, TOOL_DEFS, ZONES } from "../core/constants.js";
import { dayToDateLabel, formatGameDate, formatMoney } from "../core/utils.js";
import { getExpansionCost, getGoalProgress, getToolCost } from "../sim/systems.js";
import { getDevelopmentBrief } from "../sim/developmentBrief.js";
import { ownedTileCount } from "../core/land.js";

export function createUi(dom, state, actions) {
  let toolRenderKey = "";
  let timeRenderKey = "";
  buildTimeControls(dom.timeControls, state, actions);
  bindStaticActions(dom, state, actions);
  return {
    render() {
      const nextTimeKey = `${state.world.speed}:${state.world.stats.population}:${Math.floor((state.world.timeOfDayHours ?? 0) * 60)}`;
      if (nextTimeKey !== timeRenderKey) {
        buildTimeControls(dom.timeControls, state, actions);
        timeRenderKey = nextTimeKey;
      }
      const nextToolKey = `${state.buildCategory}:${state.world.stats.population >= 200}:${state.world.stats.population >= 250}:${state.world.city.expansionLevel}`;
      if (nextToolKey !== toolRenderKey) {
        buildToolButtons(dom.toolGrid, state, actions);
        toolRenderKey = nextToolKey;
      }
      syncActiveButtons(dom.toolGrid, state.world.selectedTool);
      syncActiveButtons(dom.timeControls, String(state.world.speed));
      dom.buildCategories.querySelectorAll("[data-build-category]").forEach((button) => button.classList.toggle("active", button.dataset.buildCategory === state.buildCategory));
      renderTopStats(dom, state);
      if (isPanelVisible("build")) {
        renderBuildToolPrices(dom, state);
        renderLandExpansion(dom, state);
      }
      if (isPanelVisible("growth")) renderGrowth(dom, state, actions);
      if (state.world.selectedTile) renderTileInspector(dom, state, actions);
      else if (!dom.tileInspectorPanel.classList.contains("hidden")) renderTileInspector(dom, state, actions);
      renderTownIdentity(dom, state);
      if (isPanelVisible("finance")) renderFinance(dom, state, actions);
      if (isPanelVisible("city")) renderCityHall(dom, state, actions);
      dom.statusLine.textContent = state.statusLine;
      dom.statusToast.textContent = state.statusLine;
    },
  };

  function isPanelVisible(panel) {
    return !document.querySelector(`[data-menu-panel="${panel}"]`)?.classList.contains("hidden");
  }
}

function buildToolButtons(container, state, actions) {
  container.innerHTML = "";
  TOOL_DEFS.forEach((tool) => {
    if (tool.category !== state.buildCategory) return;
    const button = document.createElement("button");
    const populationLocked = tool.unlockPopulation && state.world.stats.population < tool.unlockPopulation;
    const expansionLocked = tool.unlockExpansion && state.world.city.expansionLevel < tool.unlockExpansion;
    const locked = populationLocked || expansionLocked;
    const freeZone = [ZONES.RESIDENTIAL_LOW, ZONES.RESIDENTIAL_HIGH, ZONES.COMMERCIAL, ZONES.INDUSTRIAL].includes(tool.id);
    const lockLabel = populationLocked
      ? `Locked • ${tool.unlockPopulation.toLocaleString()} residents`
      : expansionLocked ? `Locked • ${tool.unlockExpansion} expansions` : null;
    button.innerHTML = `<span>${tool.label}</span>${lockLabel ? `<small>${lockLabel}</small>` : freeZone ? "<small>Free</small>" : tool.cost ? `<small>${formatMoney(getToolCost(state.world, tool.id))}</small>` : ""}`;
    button.dataset.value = tool.id;
    button.className = state.world.selectedTool === tool.id ? "active" : "";
    if (locked) {
      button.dataset.locked = "true";
      button.setAttribute("aria-disabled", "true");
      button.addEventListener("click", () => actions.showUnlockReminder(populationLocked
        ? `You need at least ${tool.unlockPopulation.toLocaleString()} residents for ${tool.label}.`
        : `You need ${tool.unlockExpansion} town expansions for ${tool.label}.`));
    } else {
      button.addEventListener("click", () => actions.selectTool(tool.id));
    }
    container.appendChild(button);
  });
  if (!container.children.length) container.innerHTML = `<div class="empty-state"><strong>Services unlock as the town grows</strong><span>The first service becomes available near 250 residents.</span></div>`;
}

function buildTimeControls(container, state, actions) {
  container.innerHTML = "";
  TIME_SPEEDS.forEach((speed) => {
    const button = document.createElement("button");
    const locked = !state.world.settings?.unlockEverything && speed.unlockPopulation && state.world.stats.population < speed.unlockPopulation;
    button.textContent = speed.label;
    button.dataset.value = String(speed.id);
    button.className = state.world.speed === speed.id ? "active" : "";
    if (locked) {
      button.dataset.locked = "true";
      button.setAttribute("aria-disabled", "true");
      button.title = `${speed.unlockPopulation.toLocaleString()} residents required`;
    }
    button.addEventListener("click", () => actions.setSpeed(speed.id));
    container.appendChild(button);
  });
}

function bindStaticActions(dom, state, actions) {
  dom.buildCategories.addEventListener("click", (event) => {
    const button = event.target.closest("[data-build-category]");
    if (button) actions.setBuildCategory(button.dataset.buildCategory);
  });
  dom.tileInspectorClose.addEventListener("click", () => {
    state.world.selectedTile = null;
    dom.tileInspectorPanel.classList.add("hidden");
  });
  dom.speedWarningCancelButton.addEventListener("click", actions.cancelHighSpeed);
  dom.speedWarningConfirmButton.addEventListener("click", actions.confirmHighSpeed);
  dom.deleteSaveCancelButton.addEventListener("click", actions.cancelDeleteSave);
  dom.deleteSaveConfirmButton.addEventListener("click", actions.confirmDeleteSave);
  dom.speedWarningModal.addEventListener("click", (event) => { if (event.target === dom.speedWarningModal) actions.cancelHighSpeed(); });
  dom.deleteSaveModal.addEventListener("click", (event) => { if (event.target === dom.deleteSaveModal) actions.cancelDeleteSave(); });
  dom.newGameButton.addEventListener("click", actions.newGame);
  dom.saveButton.addEventListener("click", actions.save);
  dom.loadButton.addEventListener("click", actions.load);
  dom.gameMenu.addEventListener("click", (event) => {
    const button = event.target.closest("[data-panel]");
    if (!button) return;
    dom.gameMenu.querySelectorAll("[data-panel]").forEach((item) => item.classList.toggle("active", item === button));
    document.querySelectorAll("[data-menu-panel]").forEach((panel) => panel.classList.toggle("hidden", panel.dataset.menuPanel !== button.dataset.panel));
    actions.setMainPanel(button.dataset.panel);
    if (button.dataset.panel === "inspect") actions.openInspect();
  });
  dom.townNameButton.addEventListener("click", actions.openTownNaming);
  const cancelTownNaming = () => {
    dom.townModal.classList.add("hidden");
    if (!state.creatingTown) return;
    // A cancelled new-file name is not a city. Return to the launcher instead
    // of leaving an unnamed, unsaved municipality running in the background.
    state.creatingTown = false;
    state.pendingTownSeed = null;
    state.homeOpen = true;
    dom.gameStage.classList.add("home-open");
    dom.homeScreen.classList.remove("hidden");
    dom.saveLibrary.classList.remove("hidden");
    dom.launcherMenu.classList.add("hidden");
  };
  dom.townCancelButton.addEventListener("click", cancelTownNaming);
  dom.townModal.addEventListener("click", (event) => {
    if (event.target === dom.townModal) cancelTownNaming();
  });
  dom.townForm.addEventListener("submit", (event) => {
    event.preventDefault();
    actions.renameTown(dom.townNameInput.value);
  });
  const updateDraftTaxLabels = () => {
    dom.householdTaxLabel.textContent = `${Number(dom.householdTaxInput.value).toFixed(1)} mills of taxable value`;
    dom.businessTaxLabel.textContent = `${Number(dom.businessTaxInput.value).toFixed(1)}% of taxable sales`;
  };
  dom.householdTaxInput.addEventListener("input", updateDraftTaxLabels);
  dom.businessTaxInput.addEventListener("input", updateDraftTaxLabels);
  dom.applyTaxButton.addEventListener("click", () => actions.setTaxes(dom.householdTaxInput.value, dom.businessTaxInput.value));
  dom.expandTownButton.addEventListener("click", actions.openLandOverview);
  dom.roleCloseButton.addEventListener("click", () => dom.roleModal.classList.add("hidden"));
  dom.roleModal.addEventListener("click", (event) => {
    if (event.target === dom.roleModal) dom.roleModal.classList.add("hidden");
  });
  dom.roleForm.addEventListener("submit", (event) => {
    event.preventDefault();
    actions.askRole(dom.roleQuestionInput.value || "What do you need from the city?");
  });
}

function renderTopStats(dom, state) {
  const { world } = state;
  const livePopulation = Object.values(world.citizens).filter((citizen) => citizen.alive).length;
  dom.dateLabel.textContent = formatGameDate(world);
  dom.populationLabel.textContent = `${livePopulation.toLocaleString()} citizens`;
  dom.populationCapacityLabel.textContent = `${world.stats.occupiedHomes.toLocaleString()} occupied • ${world.stats.housingCapacity.toLocaleString()} housing capacity`;
  dom.fundsLabel.textContent = formatMoney(world.city.funds);
  const net = world.stats.netMonthlyCashFlow;
  dom.incomeRateLabel.textContent = `${net >= 0 ? "+" : ""}${formatMoney(net)} last month`;
}

function renderBuildToolPrices(dom, state) {
  TOOL_DEFS.forEach((tool) => {
    const price = dom.toolGrid.querySelector(`[data-value="${tool.id}"] small`);
    if (!price || price.closest("button")?.dataset.locked) return;
    price.textContent = [ZONES.RESIDENTIAL_LOW, ZONES.RESIDENTIAL_HIGH, ZONES.COMMERCIAL, ZONES.INDUSTRIAL].includes(tool.id) ? "Free" : formatMoney(getToolCost(state.world, tool.id));
  });
}

function renderGrowth(dom, state, actions) {
  const { world } = state;
  const claimed = world.progression.claimedGoals;
  const rankNames = ["Survey Camp", "Hamlet", "Village", "Township", "Market Town", "Civic Center", "Regional Capital"];
  dom.rankBadge.textContent = `Rank ${claimed.length + 1} • ${rankNames[claimed.length]}`;
  const currentIndex = MAYOR_GOALS.findIndex((goal) => !claimed.includes(goal.id));
  const visibleGoals = MAYOR_GOALS.filter((goal, index) => claimed.includes(goal.id) || index === currentIndex || index === currentIndex + 1);
  dom.goalList.innerHTML = visibleGoals.map((goal) => {
    const index = MAYOR_GOALS.indexOf(goal);
    const progress = Math.min(goal.target, getGoalProgress(world, goal.id));
    const percent = Math.min(100, progress / goal.target * 100);
    const isClaimed = claimed.includes(goal.id);
    const unlocked = index === 0 || claimed.includes(MAYOR_GOALS[index - 1].id);
    const ready = unlocked && progress >= goal.target && !isClaimed;
    const previous = MAYOR_GOALS[Math.max(0, index - 1)];
    const concealed = !unlocked && getGoalProgress(world, previous.id) < previous.target * .6;
    if (concealed) return `<article class="goal-card locked concealed-goal"><div class="goal-number">LOCKED</div><div class="goal-copy"><strong>Unknown objective</strong></div></article>`;
    return `<article class="goal-card ${ready ? "ready" : ""} ${isClaimed ? "claimed" : ""} ${unlocked ? "" : "locked"}">
      <div class="goal-number">${isClaimed ? "✓" : index + 1}</div>
      <div class="goal-copy"><strong>${goal.name}</strong><span>${goal.description}</span><div class="progress-track"><span style="width:${percent}%"></span></div><small>${progress.toLocaleString()} / ${goal.target.toLocaleString()}</small></div>
      <button data-claim-goal="${goal.id}" ${ready ? "" : "disabled"}>${isClaimed ? "Claimed" : ready ? `Collect ${formatMoney(goal.reward)}` : formatMoney(goal.reward)}</button>
    </article>`;
  }).join("");
  dom.goalList.querySelectorAll("[data-claim-goal]").forEach((button) => button.addEventListener("click", () => actions.claimGoal(button.dataset.claimGoal)));

  dom.upgradeList.innerHTML = CITY_UPGRADES.map((upgrade, index) => {
    if (index > Math.floor(claimed.length / 2) + 1) return `<article class="upgrade-card locked concealed-goal"><div class="upgrade-icon">LOCKED</div></article>`;
    const purchased = world.progression.purchasedUpgrades.includes(upgrade.id);
    const affordable = world.city.funds >= upgrade.cost;
    return `<article class="upgrade-card ${upgrade.accent} ${purchased ? "purchased" : ""}"><div class="upgrade-icon">${upgradeIcon(upgrade.id)}</div><div><strong>${upgrade.name}</strong><span>${upgrade.description}</span></div><button data-buy-upgrade="${upgrade.id}" ${purchased || !affordable ? "disabled" : ""}>${purchased ? "Active" : formatMoney(upgrade.cost)}</button></article>`;
  }).join("");
  dom.upgradeList.querySelectorAll("[data-buy-upgrade]").forEach((button) => button.addEventListener("click", () => actions.buyUpgrade(button.dataset.buyUpgrade)));
}

function upgradeIcon(id) {
  return ({ "road-crew": "R", "welcome-office": "W", "utility-engineering": "U", "founder-desk": "F" })[id] || "+";
}

function renderTownIdentity(dom, state) {
  dom.townNameLabel.textContent = state.world.city.name;
  dom.townWordmark.textContent = state.world.city.name;
}

function renderLandExpansion(dom, state) {
  dom.landSummary.textContent = `${ownedTileCount(state.world.map)} tiles owned • ${state.world.city.expansionLevel} plots acquired`;
  dom.expansionCostLabel.textContent = formatMoney(getExpansionCost(state.world));
}


function renderFinance(dom, state, actions) {
  const { city, stats } = state.world;
  dom.creditBadge.textContent = `Credit ${Math.round(city.creditScore)}`;
  dom.creditBadge.title = creditDescription(city.creditScore);
  const net = stats.netMonthlyCashFlow;
  dom.financeSummary.innerHTML = [
    ["Cash reserves", formatMoney(city.funds), ""],
    ["Total debt", formatMoney(stats.totalDebt), stats.totalDebt ? "negative" : ""],
    ["Monthly operating revenue", formatMoney(city.lastMonthRevenue), city.lastMonthRevenue > 0 ? "positive" : ""],
    ["Residential rate receipts", formatMoney(city.lastMonthResidentTax ?? 0), city.lastMonthResidentTax ? "positive" : ""],
    ["Commercial rate receipts", formatMoney(city.lastMonthCommerceTax ?? 0), city.lastMonthCommerceTax ? "positive" : ""],
    ["Monthly operating expenditure", formatMoney(city.lastMonthExpenses), city.lastMonthExpenses > 0 ? "negative" : ""],
    ["Monthly operating result", `${net >= 0 ? "+" : ""}${formatMoney(net)}`, net >= 0 ? "positive" : "negative"],
    ["Monthly debt service", formatMoney(stats.monthlyDebtService), ""],
  ].map(([label, value, className]) => `<div class="finance-metric"><strong class="${className}">${value}</strong><span>${label}</span></div>`).join("");

  if (document.activeElement !== dom.householdTaxInput) dom.householdTaxInput.value = city.propertyTaxMillage ?? Math.round(city.taxRate * 1000);
  if (document.activeElement !== dom.businessTaxInput) dom.businessTaxInput.value = city.salesTaxRate ?? Math.round(city.commerceTaxRate * 1000) / 10;
  if (document.activeElement !== dom.householdTaxInput) dom.householdTaxLabel.textContent = (city.propertyTaxMillage ?? city.taxRate * 1000).toFixed(1) + " mills of taxable value";
  if (document.activeElement !== dom.businessTaxInput) dom.businessTaxLabel.textContent = city.salesTaxAuthority === false ? "State authority unavailable" : (city.salesTaxRate ?? city.commerceTaxRate * 100).toFixed(1) + "% of taxable sales";

  dom.loanProducts.innerHTML = LOAN_PRODUCTS.map((product) => {
    const available = city.creditScore >= product.minimumCredit;
    const payment = calculatePayment(product.principal, product.annualRate, product.termMonths);
    return `<article class="loan-card">
      <header><div><h4>${product.name}</h4><p>${product.bank}</p></div><span class="tag ${available ? "" : "bad"}">${available ? "Eligible" : `Credit ${product.minimumCredit}+`}</span></header>
      <p>${formatMoney(product.principal)} at ${(product.annualRate * 100).toFixed(2)}% fixed • ${product.termMonths} months</p>
      <footer><strong>${formatMoney(payment)}/month</strong><button data-loan-product="${product.id}" ${available ? "" : "disabled"}>Apply</button></footer>
    </article>`;
  }).join("");
  dom.loanProducts.querySelectorAll("[data-loan-product]").forEach((button) => button.addEventListener("click", () => actions.takeLoan(button.dataset.loanProduct)));

  const active = city.loans.filter((loan) => loan.remainingBalance > 0);
  dom.activeLoans.innerHTML = active.length ? active.map((loan) => {
    const paidPercent = 100 * (1 - loan.remainingBalance / loan.originalPrincipal);
    return `<article class="loan-card"><header><div><h4>${loan.name}</h4><p>${loan.bank}</p></div><strong>${formatMoney(loan.remainingBalance)}</strong></header>
      <div class="progress-track"><span style="width:${Math.max(1, paidPercent)}%"></span></div>
      <footer><span>${loan.paymentsRemaining} payments left</span><button data-repay-loan="${loan.id}">Pay extra</button></footer></article>`;
  }).join("") : `<p class="muted">The municipality has no outstanding loans.</p>`;
  dom.activeLoans.querySelectorAll("[data-repay-loan]").forEach((button) => button.addEventListener("click", () => actions.repayLoan(button.dataset.repayLoan)));
}

function renderCityHall(dom, state, actions) {
  const { world } = state;
  const vitals = [
    ["Businesses", Object.keys(world.businesses).length],
    ["Homes", world.stats.housingCapacity],
    ["City credit", Math.round(world.city.creditScore)],
    ["City age", `${world.year - 2026 + 1} yr`],
  ];
  dom.cityVitals.innerHTML = vitals.map(([label, value]) => `<div class="finance-metric"><strong>${value}</strong><span>${label}</span></div>`).join("");
  const utilities = world.utilities;
  const bounds = world.map.ownedBounds;
  const territory = `${bounds.maxX - bounds.minX + 1} × ${bounds.maxY - bounds.minY + 1} tiles`;
  dom.cityPolicyControls.innerHTML = '<section class="territory-charter"><p class="microcopy"><strong>Territory and infrastructure charter.</strong> Your world seed is fixed for this save. Utilities reach buildings within two tiles of a connected route.</p>'
    + `<div class="detail-row"><span>Municipal territory</span><strong>${territory} • expansion ${world.city.expansionLevel}</strong></div>`
    + `<div class="detail-row"><span>World seed</span><strong>${world.seed}</strong></div>`
    + '<button data-city-expand>Open land overview</button></section>'
    + '<p class="microcopy"><strong>Municipal utility rates.</strong> Customer accounts fund the network at the adopted margin. City facilities are operating costs, not customers.</p>'
    + '<label>Property-tax millage <strong>' + (world.city.propertyTaxMillage ?? 12).toFixed(1) + ' mills</strong><input data-city-tax="property" type="range" min="4" max="24" step="1" value="' + (world.city.propertyTaxMillage ?? 12) + '"></label>'
    + '<label>Local sales tax <strong>' + (world.city.salesTaxRate ?? 2.5).toFixed(1) + '%</strong><input data-city-tax="sales" type="range" min="0" max="5" step=".5" value="' + (world.city.salesTaxRate ?? 2.5) + '"></label>'
    + '<label>Electricity margin <strong>' + Math.round((utilities.powerRateMarkup ?? .05) * 100) + '%</strong><input data-utility-rate="power" type="range" min="-10" max="100" step="5" value="' + Math.round((utilities.powerRateMarkup ?? .05) * 100) + '"></label>'
    + '<label>Water margin <strong>' + Math.round((utilities.waterRateMarkup ?? .05) * 100) + '%</strong><input data-utility-rate="water" type="range" min="-10" max="100" step="5" value="' + Math.round((utilities.waterRateMarkup ?? .05) * 100) + '"></label>'
    + '<label>Sewage margin <strong>' + Math.round((utilities.sewageRateMarkup ?? .05) * 100) + '%</strong><input data-utility-rate="sewage" type="range" min="-10" max="100" step="5" value="' + Math.round((utilities.sewageRateMarkup ?? .05) * 100) + '"></label>'
    + '<button data-adopt-utility-rates>Adopt city rates</button>';
  dom.cityPolicyControls.querySelector("[data-adopt-utility-rates]")?.addEventListener("click", () => {
    const property = dom.cityPolicyControls.querySelector('[data-city-tax="property"]').value;
    const sales = dom.cityPolicyControls.querySelector('[data-city-tax="sales"]').value;
    const power = dom.cityPolicyControls.querySelector('[data-utility-rate="power"]').value;
    const water = dom.cityPolicyControls.querySelector('[data-utility-rate="water"]').value;
    const sewage = dom.cityPolicyControls.querySelector('[data-utility-rate="sewage"]').value;
    actions.setTaxes(property, sales);
    actions.setUtilityRates(power, water, sewage);
  });
  dom.cityPolicyControls.querySelector("[data-city-expand]")?.addEventListener("click", actions.openLandOverview);
}

function calculatePayment(principal, annualRate, termMonths) {
  const rate = annualRate / 12;
  return Math.round(principal * rate / (1 - (1 + rate) ** -termMonths));
}

function creditDescription(score) {
  if (score >= 80) return "Excellent municipal credit";
  if (score >= 65) return "Strong municipal credit";
  if (score >= 45) return "Developing municipal credit";
  return "High-risk municipal credit";
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&#39;",
    '"': "&quot;",
  })[character]);
}

function renderTileInspector(dom, state, actions = null) {
  const selected = state.world.selectedTile;
  if (!selected) {
    dom.tileInspectorPanel.classList.add("hidden");
    dom.tileInspector.dataset.renderKey = "";
    dom.tileInspector.className = "inspector empty";
    dom.tileInspector.textContent = "Select a tile on the map.";
    return;
  }
  dom.tileInspectorPanel.classList.remove("hidden");
  const tile = state.world.map.tiles[selected.y][selected.x];
  const building = tile.buildingId ? state.world.buildings[tile.buildingId] : null;
  const business = building?.businessId ? state.world.businesses[building.businessId] : null;
  const localOwner = business && !business.ownerExternal ? state.world.citizens[business.ownerId] : null;
  const outsideOwner = business?.ownerExternal ? state.world.externalOwners?.find((owner) => owner.id === business.ownerId) : null;
  const brief = getDevelopmentBrief(state.world, tile);
  const nearbyIncidents = incidentsForTile(state.world, tile).slice(0, 3);
  const residentCount = building?.kind === "residential" && !building.underConstruction
    ? building.householdIds.reduce((total, householdId) => total + (state.world.households[householdId]?.members.length ?? 0), 0)
    : 0;
  const residents = building?.kind === "residential" && !building.underConstruction
    ? building.householdIds.flatMap((householdId) => state.world.households[householdId]?.members ?? []).map((id) => state.world.citizens[id]).filter(Boolean)
    : [];
  const bounds = state.world.map.ownedBounds;
  const owned = tile.x >= bounds.minX && tile.x <= bounds.maxX && tile.y >= bounds.minY && tile.y <= bounds.maxY;
  const renderKey = [tile.x, tile.y, tile.zone, tile.buildingId, brief?.revision, brief?.voiceRevision, nearbyIncidents.map((incident) => `${incident.id}-${incident.response?.status ?? "none"}`).join(","), building?.condition, building?.householdIds.length, residentCount, residents.map((resident) => `${resident.id}-${resident.currentConcern}-${resident.currentNeed}-${resident.businessId}`).join(","), building?.underConstruction, building?.constructionDaysRemaining, building?.hasPower, building?.hasWater, building?.hasSewage, business?.ownerId].join(":");
  if (dom.tileInspector.dataset.renderKey === renderKey) return;
  dom.tileInspector.dataset.renderKey = renderKey;
  dom.tileInspector.className = "inspector";
  dom.tileInspector.innerHTML = `
    <div class="detail-stack">
      <div class="detail-row"><span>Coordinates</span><strong>${tile.x}, ${tile.y}</strong></div>
      <div class="detail-row"><span>Zone Designation</span><strong>${formatZone(tile.zone)}</strong></div>
      ${tile.zone === ZONES.ROAD ? `<div class="detail-row"><span>Road Type</span><strong>2-Lane Road</strong></div>` : ""}
      ${zoneRules(tile.zone) ? `<div class="detail-row"><span>Permitted Form</span><strong>${zoneRules(tile.zone)}</strong></div>` : ""}
      ${brief ? `<div class="detail-row"><span>Development</span><strong>${brief.outlook}</strong></div>` : ""}
      <div class="detail-row"><span>Land Rights</span><strong>${tile.locked ? "Regional authority" : owned ? "Town owned" : "Not purchased"}</strong></div>
      <div class="detail-row"><span>Landowner</span><strong>${tile.locked ? "Regional Transport Authority" : owned ? "Municipality" : "Regional land authority"}</strong></div>
      <div class="detail-row"><span>Land Value</span><strong>${Math.round(tile.landValue * 100)}</strong></div>
      <div class="detail-row"><span>Desirability</span><strong>${Math.round(tile.desirability * 100)}</strong></div>
      <div class="detail-row"><span>${building?.underConstruction ? "Intended Building" : "Building"}</span><strong>${building ? capitalize(building.type) : "None"}</strong></div>
      <div class="detail-row"><span>Building Owner</span><strong>${buildingOwnerLabel(building, business)}</strong></div>
      ${building?.kind === "residential" && !building.underConstruction ? `<div class="detail-row"><span>Households</span><strong>${building.householdIds.length} / ${building.capacity}</strong></div><div class="detail-row"><span>Residents</span><strong>${residentCount}</strong></div>` : ""}
      ${building?.underConstruction ? `<div class="detail-row"><span>Status</span><strong>${constructionStage(building)} • ${constructionProgress(building)}%</strong></div><div class="detail-row"><span>Time Remaining</span><strong>${building.constructionDaysRemaining} days</strong></div>` : building ? `<div class="detail-row"><span>Status</span><strong>Completed</strong></div>` : ""}
      ${building?.underConstruction ? `<div class="detail-row"><span>Utility Readiness</span><strong>${constructionUtilityReadiness(state.world, building)}</strong></div><div class="detail-row"><span>Delay</span><strong>None • on schedule</strong></div>` : ""}
      ${business ? `<div class="detail-row"><span>Business</span><strong>${escapeHtml(business.name)}</strong></div>` : ""}
      ${business ? `<div class="detail-row"><span>Workforce</span><strong>${business.employees.filter((id) => state.world.citizens[id]?.alive).length} / ${business.openJobs} jobs filled</strong></div>` : ""}
      ${business ? `<div class="detail-row"><span>Business Owner</span><strong>${escapeHtml(localOwner ? `Resident Owner • ${localOwner.firstName} ${localOwner.lastName}` : outsideOwner ? `External Owner • ${outsideOwner.firstName} ${outsideOwner.lastName} • ${outsideOwner.originTown}` : "Owner record unavailable")}</strong></div>` : ""}
      ${nearbyIncidents.length ? `<div class="detail-row"><span>Police Record</span><strong>${escapeHtml(policeResponseLabel(nearbyIncidents[0]))}</strong></div>` : ""}
    </div>
    ${residents.length ? `<div class="development-brief"><span class="brief-label">Residents in this home</span><div class="resident-roster">${residents.map((resident) => residentInspectionCard(state.world, resident)).join("")}</div></div>` : ""}
    ${brief ? `<div class="development-brief ${brief.outlook.toLowerCase()}"><span class="brief-label">${brief.opinions.length ? building?.kind === "residential" && building.householdIds.length === 0 ? "Nearby residents" : "Resident views" : building?.underConstruction ? "Construction notes" : "Why this site is waiting"}</span>${brief.opinions.length ? brief.opinions.map((opinion) => `<blockquote><strong>${escapeHtml(opinion.name)}</strong><small>${escapeHtml(opinion.point ?? "Resident view")}</small><span>${escapeHtml(opinion.text)}</span></blockquote>`).join("") : `<ul class="brief-reasons">${brief.reasons.slice(0, 3).map((reason) => `<li>${escapeHtml(capitalize(reason))}.</li>`).join("")}</ul>`}</div>` : ""}
  `;
  dom.tileInspector.querySelectorAll("[data-inspect-citizen]").forEach((button) => {
    button.addEventListener("click", () => {
      if (actions?.selectCitizen) actions.selectCitizen(button.dataset.inspectCitizen);
      else state.world.selectedEntity = { type: "citizen", id: button.dataset.inspectCitizen };
    });
  });
}


function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatZone(value) {
  return ({ residentialLow: "Low-Density Residential", residentialHigh: "High-Density Residential", commercial: "Commercial", industrial: "Industrial", road: "Road", empty: "Unzoned" })[value] ?? capitalize(value);
}

function zoneRules(value) {
  return ({
    residentialLow: "Detached houses • low capacity",
    residentialHigh: "Apartments • high capacity and utility use",
    commercial: "Shops, restaurants, and local services",
    industrial: "Factories, logistics, and production",
  })[value] ?? "";
}

function buildingOwnerLabel(building, business) {
  if (!building) return "None";
  if (business) return escapeHtml(`${business.name} • operating company`);
  return "Municipality • current title holder";
}

function residentInspectionCard(world, resident) {
  const business = resident.businessId ? world.businesses[resident.businessId] : null;
  const job = business ? business.name : resident.lifeStage === "child" ? "School-age resident" : "Unemployed";
  const interests = (resident.interests ?? []).slice(0, 3).join(", ");
  return `<button class="resident-roster-card" data-inspect-citizen="${resident.id}">
    <strong>${escapeHtml(resident.firstName)} ${escapeHtml(resident.lastName)}</strong>
    <span>${Math.floor(resident.age)} years old • ${escapeHtml(resident.lifeStage)}</span>
    <span>${escapeHtml(job)}</span>
    <span>Needs: ${escapeHtml(resident.currentNeed ?? resident.currentConcern ?? "Keep daily life stable")}</span>
    ${interests ? `<small>${escapeHtml(interests)}</small>` : ""}
  </button>`;
}


function constructionProgress(building) {
  const total = Math.max(1, building.constructionTotalDays ?? building.constructionDaysRemaining ?? 1);
  return Math.round((1 - building.constructionDaysRemaining / total) * 100);
}

function constructionStage(building) {
  const progress = constructionProgress(building);
  return progress < 34 ? "Foundation" : progress < 75 ? "Structure" : "Nearly complete";
}

function constructionUtilityReadiness(world, building) {
  const nearby = [[building.x, building.y], [building.x + 1, building.y], [building.x - 1, building.y], [building.x, building.y + 1], [building.x, building.y - 1]]
    .map(([x, y]) => world.map.tiles[y]?.[x]).filter(Boolean);
  const power = nearby.some((tile) => tile.powerLine);
  const pipe = nearby.some((tile) => tile.pipe);
  if (power && pipe) return "Power and pipe routes ready";
  if (power) return "Power ready • pipe route missing";
  if (pipe) return "Pipe ready • power route missing";
  return "Power and pipe routes missing";
}

function incidentsForTile(world, tile) {
  return (world.crime?.incidentArchive ?? []).filter((incident) => {
    if (!incident.location) return false;
    return Math.abs(incident.location.x - tile.x) + Math.abs(incident.location.y - tile.y) <= 1;
  }).sort((a, b) => b.day - a.day);
}

function policeResponseLabel(incident) {
  const response = incident.response;
  if (!response) return `${capitalize(incident.type)} recorded; response pending`;
  if (response.status === "arrived") return `${capitalize(response.source)} police arrived`;
  if (response.status === "dispatched") return `${capitalize(response.source)} police dispatched • ${Math.round(response.delayMinutes)} min`;
  if (response.status === "access blocked") return "Local police blocked by disconnected roads";
  return "Regional police unavailable";
}

function syncActiveButtons(container, activeValue) {
  container.querySelectorAll("button").forEach((button) => {
    button.classList.toggle("active", button.dataset.value === String(activeValue));
  });
}
