export const MAP_WIDTH = 64;
export const MAP_HEIGHT = 40;
export const START_YEAR = 2026;
export const START_DAY = 1;
export const DAYS_PER_MONTH = 30;
export const MONTHS_PER_YEAR = 12;
export const STARTING_FUNDS = 400000;
export const SAVE_KEY = "city-life-simulator-save-v1";
export const INITIAL_SEED = 133742;

export const ZONES = {
  EMPTY: "empty",
  ROAD: "road",
  RESIDENTIAL: "residentialLow",
  RESIDENTIAL_LOW: "residentialLow",
  RESIDENTIAL_HIGH: "residentialHigh",
  COMMERCIAL: "commercial",
  INDUSTRIAL: "industrial",
};

export const BUILDING_TYPES = {
  HOUSE: "house",
  APARTMENT: "apartment",
  SHOP: "shop",
  FACTORY: "factory",
  POWER_PLANT: "powerPlant",
  WATER_TOWER: "waterTower",
  BASIC_WATER_FILTER: "basicWaterFilter",
  SEWAGE_OUTFALL: "sewageOutfall",
  ADVANCED_WATER_TREATMENT: "advancedWaterTreatment",
  POLICE_STATION: "policeStation",
};

// Different land uses become viable at different demand levels.
export const DEVELOPMENT_THRESHOLDS = {
  residentialLow: 0.38,
  residentialHigh: 0.46,
  commercial: 0.32,
  industrial: 0.36,
};

export const TOOL_DEFS = [
  { id: ZONES.ROAD, label: "2-Lane Road", cost: 120, category: "zoning" },
  { id: ZONES.RESIDENTIAL_LOW, label: "Low-Density Residential", cost: 0, category: "zoning" },
  { id: ZONES.RESIDENTIAL_HIGH, label: "High-Density Residential", cost: 0, unlockPopulation: 250, category: "zoning" },
  { id: ZONES.COMMERCIAL, label: "Commercial", cost: 0, category: "zoning" },
  { id: ZONES.INDUSTRIAL, label: "Industrial", cost: 0, category: "zoning" },
  { id: "powerLine", label: "Overhead Power Line", cost: 25, category: "electricity" },
  { id: "undergroundCable", label: "Underground Power Cable", cost: 85, category: "electricity" },
  { id: "powerPlant", label: "Power Station", cost: 65000, category: "electricity" },
  { id: "bulldozePower", label: "Bulldoze", cost: 30, category: "electricity" },
  { id: "pipe", label: "Water + Sewage Pipe", cost: 60, category: "plumbing" },
  { id: "basicWaterFilter", label: "Basic Water Filter", cost: 28000, category: "plumbing" },
  { id: "sewageOutfall", label: "Sewage Outfall", cost: 18000, category: "plumbing" },
  { id: "advancedWaterTreatment", label: "Advanced Treatment Plant", cost: 140000, unlockPopulation: 600, category: "plumbing" },
  { id: "bulldozePipe", label: "Bulldoze", cost: 30, category: "plumbing" },
  { id: "policeStation", label: "Police Station", cost: 90000, unlockPopulation: 250, category: "services" },
  { id: "bulldoze", label: "Bulldoze", cost: 30, category: "zoning" },
];

export const TIME_SPEEDS = [
  { id: 0, label: "Pause" },
  { id: 1, label: "1x" },
  { id: 2, label: "2x", unlockPopulation: 75 },
  { id: 5, label: "5x", unlockPopulation: 350 },
  { id: 10, label: "10x", unlockPopulation: 1000 },
];

export const ZONE_COSTS = {
  road: 120,
  residential: 0,
  residentialLow: 0,
  residentialHigh: 0,
  commercial: 0,
  industrial: 0,
  powerLine: 25,
  undergroundCable: 85,
  pipe: 60,
  basicWaterFilter: 28000,
  sewageOutfall: 18000,
  advancedWaterTreatment: 140000,
  bulldoze: 30,
  bulldozePower: 30,
  bulldozePipe: 30,
  powerPlant: 65000,
  waterTower: 42000,
  policeStation: 90000,
};

export const BASE_EXPANSION_COST = 75000;

export const MAYOR_GOALS = [
  { id: "street-plan", name: "Draw the First Blocks", description: "Place 8 town-owned road tiles.", metric: "roads", target: 8, reward: 8000 },
  { id: "welcome-ten", name: "Welcome Committee", description: "Grow to 10 residents.", metric: "population", target: 10, reward: 15000 },
  { id: "utility-ready", name: "Essential Connections", description: "Generate local power and run a combined main from a nearby lake, river, or coast.", metric: "utilities", target: 2, reward: 22000 },
  { id: "main-street", name: "Main Street Opens", description: "Support the first resident-owned business.", metric: "businesses", target: 1, reward: 28000 },
  { id: "balanced-books", name: "Balanced Books", description: "Finish a month with positive cash flow.", metric: "positiveMonth", target: 1, reward: 35000 },
  { id: "town-century", name: "A Real Town", description: "Reach 100 residents.", metric: "population", target: 100, reward: 60000 },
];

export const CITY_UPGRADES = [
  { id: "road-crew", name: "Rapid Road Crew", description: "Road construction costs 20% less.", cost: 30000, accent: "coral" },
  { id: "welcome-office", name: "Welcome Office", description: "Raises residential demand and move-in momentum.", cost: 45000, accent: "mint" },
  { id: "utility-engineering", name: "Utility Engineering", description: "Power, water, and sewage facilities gain 25% capacity.", cost: 70000, accent: "blue" },
  { id: "founder-desk", name: "Founder Support Desk", description: "More of the 10% entrepreneur pool can qualify to open businesses.", cost: 90000, accent: "gold" },
];

export const BUILDING_COLORS = {
  [ZONES.EMPTY]: "#76b852",
  [ZONES.ROAD]: "#44505e",
  [ZONES.RESIDENTIAL]: "#cfe7a7",
  [ZONES.RESIDENTIAL_HIGH]: "#8fcb91",
  [ZONES.COMMERCIAL]: "#ffe49a",
  [ZONES.INDUSTRIAL]: "#e6b0ad",
  [BUILDING_TYPES.HOUSE]: "#79a85d",
  [BUILDING_TYPES.APARTMENT]: "#4d8f56",
  [BUILDING_TYPES.SHOP]: "#d7aa2a",
  [BUILDING_TYPES.FACTORY]: "#b46a63",
  [BUILDING_TYPES.POWER_PLANT]: "#e67e22",
  [BUILDING_TYPES.WATER_TOWER]: "#2b9ed8",
  [BUILDING_TYPES.BASIC_WATER_FILTER]: "#4fb6c2",
  [BUILDING_TYPES.SEWAGE_OUTFALL]: "#6c7564",
  [BUILDING_TYPES.ADVANCED_WATER_TREATMENT]: "#75aeb5",
  [BUILDING_TYPES.POLICE_STATION]: "#315b7a",
};

export const LOAN_PRODUCTS = [
  {
    id: "civic-starter",
    bank: "First Municipal Credit Union",
    name: "Working Capital Line",
    principal: 50000,
    annualRate: 0.045,
    termMonths: 36,
    minimumCredit: 0,
    financingType: "revolving municipal credit line",
    securityPledge: "general revenues",
    useOfProceeds: "Short-term capital and cash-flow resilience",
    maximumDebtServiceShare: 0.32,
  },
  {
    id: "infrastructure",
    bank: "Civic Infrastructure Bank",
    name: "Essential Works Note",
    principal: 150000,
    annualRate: 0.0575,
    termMonths: 72,
    minimumCredit: 45,
    financingType: "limited-tax capital note",
    securityPledge: "property-tax levy",
    useOfProceeds: "Eligible public infrastructure",
    maximumDebtServiceShare: 0.22,
  },
  {
    id: "metro-expansion",
    bank: "Meridian Public Finance",
    name: "Growth Reserve Facility",
    principal: 350000,
    annualRate: 0.069,
    termMonths: 120,
    minimumCredit: 62,
    financingType: "direct bank loan",
    securityPledge: "general revenues",
    useOfProceeds: "Long-term expansion capital",
    maximumDebtServiceShare: 0.18,
  },
];

export const TOWN_NAME_PARTS = {
  prefixes: ["Ash", "Bell", "Cedar", "Clear", "Fox", "Grand", "Green", "Lake", "North", "Oak", "River", "Rose", "Silver", "Stone", "West", "Willow"],
  suffixes: ["borough", "bridge", "dale", "field", "ford", "haven", "mere", "mont", "port", "ridge", "stead", "view", "wick", "wood"],
};
