const GAME_VERSION = "a15";
const GITHUB_PAGE_URL = "https://github.com/opioid-abuser/mines-corps";

// Settings
let numberNotation = 'standard';   // 'standard' (k, M, G, T) ou 'scientific'

// Ressources
const resources = {
    crystal: new Decimal(10),
    metal: new Decimal(10),
    deuterium: new Decimal(0),
    energy: new Decimal(0),
    titanite: new Decimal(0)
};

// Compteurs de mines
const minesCount = {
    crystal: 0,
    metal: 0,
    deuterium: 0,
    titanite: 0
};

// Déblocages
let deuteriumUnlocked = false;
let deuteriumStorageLevel = 1;
let powerPlantLevel = 0;
let titaniteUnlocked = false;
let naniteUnlocked = false;
let nanitePlantLevel = 0;
let naniteBuilding1 = false;
let naniteBuilding2 = false;
let naniteBuilding3 = false;
let spaceTabUnlocked = false;

// Space mining
let spaceFleetSize = 0;
let spaceMiningSpeedLevel = 0;
let spaceTravelSpeedLevel = 0;
let spaceLootBonusLevel = 0;
let spaceDeuteriumDiscountLevel = 0;
let totalAsteroidsMined = 0;

// Current mission state (one mission at a time, or you can scale with fleet size)
let missionState = null;
let spaceAutoLaunch = false;
// { stage: 'traveling' | 'mining' | 'returning', progress: 0 (seconds), asteroidResources: { metal, crystal, titanite }, totalTime: float }

// Coûts de base
const BASE_COST_CRYSTAL = 10;
const BASE_COST_METAL = 10;
const BASE_COST_DEUTERIUM = { crystal: 100, metal: 50 };
const BASE_COST_TITANITE = { crystal: 5000, metal: 2500, deuterium: 1000 };
const COST_GROWTH = 1.15;
const COST_GROWTH_DEUTERIUM = 1.65
const COST_GROWTH_TITANITE = 1.64
const DEUTERIUM_PER_MINE = 0.1;
const TITANITE_PER_MINE = 0.05;
const NANITE_PLANT_COSTS = [
    {crystal: 1e10, metal: 1e9, deuterium: 1e6, titanite: 1e7},   // Niveau 1
    {crystal: 5e10, metal: 2e9, deuterium: 2e6, titanite: 3e7}, // Niveau 2
    {crystal: 1e11, metal: 3e9, deuterium: 6e6, titanite: 7e7} // Niveau 3
];

const SPACE_TRAVEL_TIME_BASE = 10; // seconds for one-way trip
const SPACE_MINING_TIME_BASE = 15; // seconds to mine asteroid
const SPACE_DEUTERIUM_COST_PERCENT = 0.2; // % of deuterium production per second
const SPACE_LOOT_PERCENT = 0.3;           // % of current production per resource
const SPACE_FLEET_COST_BASE = 3e4;        // energy cost for first fleet slot
const SPACE_FLEET_MULTIPLIER = 0.2;       // each fleet level adds % to loot percentage

// Productions calculées
let crystalProduction = new Decimal(0);
let metalProduction = new Decimal(0);
let deuteriumProduction = new Decimal(0);
let deuteriumConsumption = new Decimal(0);
let energyProduction = new Decimal(0);
let titaniteProduction = new Decimal(0);

// --- Fonctions globales ---
function getAllMinesCount() {
    return Object.values(minesCount).reduce((a, b) => a + b, 0);
}

// --- Coûts des mines ---
function getCostCrystalMine() {
    const count = minesCount.crystal;
    const reduction = getUpgradeEffect('costReduction');
    return Decimal.max(1, new Decimal(BASE_COST_CRYSTAL).times(Decimal.pow(COST_GROWTH, count)).times(1 - reduction));
}

function getCostMetalMine() {
    const count = minesCount.metal;
    const reduction = getUpgradeEffect('costReduction');
    return Decimal.max(1, new Decimal(BASE_COST_METAL).times(Decimal.pow(COST_GROWTH, count)).times(1 - reduction));
}

function getCostDeuteriumMine() {
    const count = minesCount.deuterium;
    const reduction = 0;//getUpgradeEffect('costReduction');
    return {
        crystal: Decimal.max(1, new Decimal(BASE_COST_DEUTERIUM.crystal).times(Decimal.pow(COST_GROWTH_DEUTERIUM, count)).times(1 - reduction)),
        metal: Decimal.max(1, new Decimal(BASE_COST_DEUTERIUM.metal).times(Decimal.pow(COST_GROWTH_DEUTERIUM, count)).times(1 - reduction))
    };
}

function getCostTitaniteMine() {
    const count = minesCount.titanite;
    const reduction = getUpgradeEffect('costReduction');
    return {
        crystal: Decimal.max(1, new Decimal(BASE_COST_TITANITE.crystal).times(Decimal.pow(COST_GROWTH_TITANITE, count)).times(1 - reduction)),
        metal: Decimal.max(1, new Decimal(BASE_COST_TITANITE.metal).times(Decimal.pow(COST_GROWTH_TITANITE, count)).times(1 - reduction)),
        deuterium: Decimal.max(1, new Decimal(BASE_COST_TITANITE.deuterium).times(Decimal.pow(COST_GROWTH_TITANITE, count)).times(1 - reduction))
    };
}

// --- Vérifications de déblocage ---
function checkDeuteriumUnlock() {
    if (!deuteriumUnlocked && minesCount.crystal >= 20 && minesCount.metal >= 20) {
        deuteriumUnlocked = true;
    }
}

function checkTitaniteUnlock() {
    if (!titaniteUnlocked && powerPlantLevel >= 10) {
        titaniteUnlocked = true;
    }
}

function checkNaniteUnlock() {
    if (!naniteUnlocked && minesCount.titanite >= 30) {
        naniteUnlocked = true;
    }
}

// --- Automatisations ---
const AUTOMATION_COST_ENERGY = new Decimal(1900);
const AUTOMATION_COST_TITANITE = new Decimal(2900000);
const automations = [
    {
        id: 'autoCrystal',
        name: 'Crystal mine',
        desc: 'Automatically purchase crystal mines.',
        costEnergy: AUTOMATION_COST_ENERGY,
        costTitanite: AUTOMATION_COST_TITANITE,
        type: 'mine',
        target: 'crystal',
        unlocked: false,
        active: false,
        lastTick: 0,
        requires: null
    },
    {
        id: 'autoMetal',
        name: 'Iron mine',
        desc: 'Automatically purchase iron mines.',
        costEnergy: AUTOMATION_COST_ENERGY,
        costTitanite: AUTOMATION_COST_TITANITE,
        type: 'mine',
        target: 'metal',
        unlocked: false,
        active: false,
        lastTick: 0,
        requires: null
    },
    {
        id: 'autoDeuterium',
        name: 'Deuterium mine',
        desc: 'Automatically purchase deuterium mines.',
        costEnergy: AUTOMATION_COST_ENERGY,
        costTitanite: AUTOMATION_COST_TITANITE,
        type: 'mine',
        target: 'deuterium',
        unlocked: false,
        active: false,
        lastTick: 0,
        requires: 'deuteriumUnlocked'
    },
    {
        id: 'autoTitanite',
        name: 'Titanite Mine',
        desc: 'Automatically purchase titanite mines.',
        costEnergy: AUTOMATION_COST_ENERGY,
        costTitanite: AUTOMATION_COST_TITANITE,
        type: 'mine',
        target: 'titanite',
        unlocked: false,
        active: false,
        lastTick: 0,
        requires: 'titaniteUnlocked'
    },
    {
        id: 'autoProdBoost',
        name: 'Productivity',
        desc: 'Automatically purchase Productivity.',
        costEnergy: AUTOMATION_COST_ENERGY,
        costTitanite: AUTOMATION_COST_TITANITE,
        type: 'upgrade',
        upgradeId: 'prodBoost',
        unlocked: false,
        active: false,
        lastTick: 0,
        requires: null
    },
    {
        id: 'autoCostReduction',
        name: 'High-efficiency drilling',
        desc: 'Automatically purchase High-efficiency drilling.',
        costEnergy: AUTOMATION_COST_ENERGY,
        costTitanite: AUTOMATION_COST_TITANITE,
        type: 'upgrade',
        upgradeId: 'costReduction',
        unlocked: false,
        active: false,
        lastTick: 0,
        requires: null
    },
    {
        id: 'autoPassiveCrystal',
        name: 'Prospection cristal',
        desc: 'Automatically purchase Prospection cristal.',
        costEnergy: AUTOMATION_COST_ENERGY,
        costTitanite: AUTOMATION_COST_TITANITE,
        type: 'upgrade',
        upgradeId: 'passiveCrystal',
        unlocked: false,
        active: false,
        lastTick: 0,
        requires: null
    },
    {
        id: 'autoSynergy',
        name: 'Mining Synergy',
        desc: 'Automatically purchase Mining Synergy.',
        costEnergy: AUTOMATION_COST_ENERGY,
        costTitanite: AUTOMATION_COST_TITANITE,
        type: 'upgrade',
        upgradeId: 'synergy',
        unlocked: false,
        active: false,
        lastTick: 0,
        requires: null
    }
];

function buyAutomation(id) {
    const auto = automations.find(a => a.id === id);
    if (!auto || auto.unlocked) return false;
    if (resources.energy.lt(auto.costEnergy) || resources.titanite.lt(auto.costTitanite)) return false;
    resources.energy = resources.energy.sub(auto.costEnergy);
    resources.titanite = resources.titanite.sub(auto.costTitanite);
    auto.unlocked = true;
    return true;
}

function toggleAutomation(id) {
    const auto = automations.find(a => a.id === id);
    if (!auto || !auto.unlocked) return false;
    auto.active = !auto.active;
    return true;
}

function processAutomations(timestamp) {
    for (const auto of automations) {
        if (!auto.unlocked || !auto.active) continue;
        // Vérifier les conditions de déblocage spécifiques (ex: deuteriumUnlocked)
        if (auto.requires === 'deuteriumUnlocked' && !deuteriumUnlocked) continue;
        if (auto.requires === 'titaniteUnlocked' && !titaniteUnlocked) continue;
        if (timestamp - auto.lastTick < automationInterval) continue;
        auto.lastTick = timestamp;

        if (auto.type === 'mine') {
            const target = auto.target;
            let success = false;
            switch (target) {
                case 'crystal':
                    if (resources.crystal.gte(getCostCrystalMine())) {
                        resources.crystal = resources.crystal.sub(getCostCrystalMine());
                        minesCount.crystal++;
                        success = true;
                    }
                    break;
                case 'metal':
                    if (resources.metal.gte(getCostMetalMine())) {
                        resources.metal = resources.metal.sub(getCostMetalMine());
                        minesCount.metal++;
                        success = true;
                    }
                    break;
                case 'deuterium':
                    const costD = getCostDeuteriumMine();
                    if (resources.crystal.gte(costD.crystal) && resources.metal.gte(costD.metal)) {
                        resources.crystal = resources.crystal.sub(costD.crystal);
                        resources.metal = resources.metal.sub(costD.metal);
                        minesCount.deuterium++;
                        success = true;
                    }
                    break;
                case 'titanite':
                    const costT = getCostTitaniteMine();
                    if (resources.crystal.gte(costT.crystal) && resources.metal.gte(costT.metal) && resources.deuterium.gte(costT.deuterium)) {
                        resources.crystal = resources.crystal.sub(costT.crystal);
                        resources.metal = resources.metal.sub(costT.metal);
                        resources.deuterium = resources.deuterium.sub(costT.deuterium);
                        minesCount.titanite++;
                        success = true;
                    }
                    break;
            }
            if (success) {
                recalcProduction();
                checkDeuteriumUnlock();
                checkNaniteUnlock();
            }
        } else if (auto.type === 'upgrade') {
            const up = upgradesData.find(u => u.id === auto.upgradeId);
            if (up && up.level < up.maxLevel) {
                const costCrystal = new Decimal(up.baseCostCrystal).times(Decimal.pow(up.costMult, up.level));
                const costMetal = new Decimal(up.baseCostMetal).times(Decimal.pow(up.costMult, up.level));
                if (resources.crystal.gte(costCrystal) && resources.metal.gte(costMetal)) {
                    resources.crystal = resources.crystal.sub(costCrystal);
                    resources.metal = resources.metal.sub(costMetal);
                    up.level++;
                    recalcProduction();
                }
            }
        } else if (auto.type === 'spaceMission') {
            if (spaceTabUnlocked && !missionState) {
                startSpaceMission();
            }
        }
    }
}

// --- Réservoir deutérium ---
function getMaxDeuteriumLevel() {
    const base = (powerPlantLevel >= 10) ? 20 : 10;
    const bonus = getTitaniteUpgradeEffect('deutStorageBoost') || 0;
    return base + bonus;
}

function getMaxDeuterium() {
    const effectiveLevel = Math.min(deuteriumStorageLevel, getMaxDeuteriumLevel());
    let cap = Decimal.floor(Decimal.pow(1.5, effectiveLevel - 1).times(40));
    // bonus succès
    cap = cap.times(1 + achievementBonuses.deuteriumStorage);
    return cap;
}

function getStorageUpgradeCost() {
    const mult = Decimal.pow(1.8, deuteriumStorageLevel - 1);
    return {
        crystal: new Decimal(200).times(mult).floor(),
        metal: new Decimal(100).times(mult).floor()
    };
}

function upgradeDeuteriumStorage() {
    if (deuteriumStorageLevel >= getMaxDeuteriumLevel() || !deuteriumUnlocked) return false;
    const cost = getStorageUpgradeCost();
    if (resources.crystal.lt(cost.crystal) || resources.metal.lt(cost.metal)) return false;
    resources.crystal = resources.crystal.sub(cost.crystal);
    resources.metal = resources.metal.sub(cost.metal);
    deuteriumStorageLevel++;
    resources.deuterium = Decimal.min(resources.deuterium, getMaxDeuterium());
    return true;
}

// --- Centrale électrique ---
function getMaxPowerPlantLevel() {
    const base = 10;
    const bonus = getTitaniteUpgradeEffect('powerPlantMax') || 0;
    return base + bonus;
}

function getDeuteriumConsumption() {
    if (powerPlantLevel === 0) return new Decimal(0);
    return new Decimal(25).times(powerPlantLevel).pow(powerPlantLevel/8);
}

function getEnergyProduction() {
    if (powerPlantLevel === 0) return new Decimal(0);
    let prod = new Decimal(1).times(powerPlantLevel);
    const surcharge = getEnergyUpgradeEffect('overcharge') || 0;
    const titanProd = getTitaniteUpgradeEffect('energyProdBoost') || 0;
    prod = prod.times(1 + surcharge).times(1 + titanProd);
    // Bonus synergie titanite
    const titaniteAmpEffect = getTitaniteUpgradeEffect('titaniteAmp') || 0;
    prod = prod.sqr(1 + titaniteAmpEffect);
    return prod;
}

function getMaxEnergy() {
    if (powerPlantLevel === 0) return new Decimal(0);
    let cap = new Decimal(100).times(powerPlantLevel);
    const storageBonus = getEnergyUpgradeEffect('storage') || 0;
    const titanStorage = getTitaniteUpgradeEffect('energyStorageTitan') || 0;
    cap = cap.times(1 + storageBonus + titanStorage + achievementBonuses.energyStorage);
    return cap;
}

function getPowerPlantCost() {
    const mult = Decimal.pow(2, powerPlantLevel);
    return {
        crystal: new Decimal(500).times(mult).floor(),
        metal: new Decimal(250).times(mult).floor()
    };
}

function canBuyPowerPlant() {
    if (powerPlantLevel >= getMaxPowerPlantLevel()) return false;
    if (!deuteriumUnlocked || deuteriumStorageLevel < 10) return false;
    const cost = getPowerPlantCost();
    return resources.crystal.gte(cost.crystal) && resources.metal.gte(cost.metal);
}

function buyPowerPlant() {
    if (!canBuyPowerPlant()) return false;
    const cost = getPowerPlantCost();
    resources.crystal = resources.crystal.sub(cost.crystal);
    resources.metal = resources.metal.sub(cost.metal);
    powerPlantLevel++;
    recalcProduction();
    resources.energy = Decimal.min(resources.energy, getMaxEnergy());
    checkTitaniteUnlock();
    return true;
}

function downgradePowerPlant() {
    if (powerPlantLevel <= 0) return false;
    powerPlantLevel--;
    recalcProduction();
    resources.energy = Decimal.min(resources.energy, getMaxEnergy());
    return true;
}


// --- Fonctions d'accès aux effets d'upgrades ---
function getUpgradeEffect(id) {
    const up = upgradesData.find(u => u.id === id);
    if (up) return up.getEffect(up.level);
    return 0;
}

function getEnergyUpgradeEffect(id) {
    const up = energyUpgradesData.find(u => u.id === id);
    if (up) return up.getEffect();
    return 0;
}

function getTitaniteUpgradeEffect(id) {
    const up = titaniteUpgradesData.find(u => u.id === id);
    if (up) return up.getEffect();
    return 0;
}

function buyNanitePlant() {
    if (nanitePlantLevel >= 3) return false;
    const cost = NANITE_PLANT_COSTS[nanitePlantLevel];
    if (resources.crystal.lt(cost.crystal) || resources.metal.lt(cost.metal) ||
        resources.deuterium.lt(cost.deuterium) || resources.titanite.lt(cost.titanite)) return false;
    resources.crystal = resources.crystal.sub(cost.crystal);
    resources.metal = resources.metal.sub(cost.metal);
    resources.deuterium = resources.deuterium.sub(cost.deuterium);
    resources.titanite = resources.titanite.sub(cost.titanite);
    nanitePlantLevel++;
    recalcProduction();
    return true;
}

// --- Space tab ---
function getSpaceTravelTime() {
    // Each speed level reduces travel time by 15%
    return SPACE_TRAVEL_TIME_BASE * Math.pow(0.85, spaceTravelSpeedLevel);
}

function getSpaceMiningTime() {
    // Each mining speed level reduces mining time by 10%
    return SPACE_MINING_TIME_BASE * Math.pow(0.90, spaceMiningSpeedLevel);
}

function getSpaceDeuteriumCost() {
    if (deuteriumProduction.eq(0)) return new Decimal(0);
    const discount = Math.min(spaceDeuteriumDiscountLevel * 0.1, 0.9);
    const baseCost = deuteriumProduction.times(SPACE_DEUTERIUM_COST_PERCENT);
    return Decimal.floor(baseCost.times(1 - discount));
}

function getSpaceLootBonus() {
    // Base loot percentage + fleet bonus + loot level bonus
    const fleetBonus = 1 + spaceFleetSize * SPACE_FLEET_MULTIPLIER;
    const lootLevelBonus = 1 + spaceLootBonusLevel * 0.2;
    return SPACE_LOOT_PERCENT * fleetBonus * lootLevelBonus;
}

function getFleetCost() {
    return Decimal.floor(new Decimal(SPACE_FLEET_COST_BASE).times(Decimal.pow(2, spaceFleetSize)));
}

function startSpaceMission() {
    if (missionState) return false;
    const deutCost = getSpaceDeuteriumCost();
    if (resources.deuterium.lt(deutCost)) return false;
    resources.deuterium = resources.deuterium.sub(deutCost);

    // Calculate asteroid resources based on current production rates
    const lootMultiplier = getSpaceLootBonus();
    // Add some randomness: multiply by random factor between 0.8 and 1.2
    const randomFactor = 0.8 + Math.random() * 0.4;
    const crystalGain = crystalProduction.times(lootMultiplier * randomFactor).floor();
    const metalGain = metalProduction.times(lootMultiplier * randomFactor).floor();
    const titaniteGain = titaniteProduction.times(lootMultiplier * randomFactor).floor();

    missionState = {
        stage: 'traveling',
        progress: 0,
        asteroidResources: {
            crystal: crystalGain.toNumber(),
            metal: metalGain.toNumber(),
            titanite: titaniteGain.toNumber()
        },
        travelTime: getSpaceTravelTime(),
        miningTime: getSpaceMiningTime()
    };
    return true;
}

function updateSpaceMission(dt) {
    if (!missionState) return;

    missionState.progress += dt;

    if (missionState.stage === 'traveling') {
        if (missionState.progress >= missionState.travelTime) {
            missionState.stage = 'mining';
            missionState.progress = 0;
        }
    } else if (missionState.stage === 'mining') {
        if (missionState.progress >= missionState.miningTime) {
            // Récolte
            const res = missionState.asteroidResources;
            resources.crystal = resources.crystal.add(res.crystal);
            resources.metal = resources.metal.add(res.metal);
            resources.titanite = resources.titanite.add(res.titanite);

            // Retour
            missionState.stage = 'returning';
            missionState.progress = 0;
        }
    } else if (missionState.stage === 'returning') {
        if (missionState.progress >= missionState.travelTime) {
            totalAsteroidsMined++;
            missionState = null;
            return true;
        }
    }
    return false;
}

// --- Production ---
function recalcProduction() {
    const prodBoost = getUpgradeEffect('prodBoost');
    const synergy = getUpgradeEffect('synergy');
    const passiveCrystal = getUpgradeEffect('passiveCrystal');
    const synergyBonus = 1 + synergy * getAllMinesCount();
    const perMineBase = 1 + prodBoost;
    const perMetalMineBase = perMineBase * 1.5;

    if (naniteBuilding2) {
        crystalProduction = new Decimal(Math.floor(minesCount.crystal * 1.8)).add(passiveCrystal).times(perMineBase).times(synergyBonus);
        metalProduction = new Decimal(Math.floor(minesCount.metal * 1.8)).times(perMetalMineBase).times(synergyBonus);
        deuteriumProduction = new Decimal(Math.floor(minesCount.deuterium * 1.8)).times(DEUTERIUM_PER_MINE + prodBoost).times(synergyBonus);
        if (titaniteUnlocked) {
            titaniteProduction = new Decimal(minesCount.titanite).times(TITANITE_PER_MINE + prodBoost).times(synergyBonus);
            const amp = getTitaniteUpgradeEffect('titaniteAmp') || 0;
            titaniteProduction = titaniteProduction.times(1 + amp);
        } else {
            titaniteProduction = new Decimal(0);
        }
    } else {
        crystalProduction = new Decimal(minesCount.crystal).add(passiveCrystal).times(perMineBase).times(synergyBonus);
        metalProduction = new Decimal(minesCount.metal).times(perMetalMineBase).times(synergyBonus);
        deuteriumProduction = new Decimal(minesCount.deuterium).times(DEUTERIUM_PER_MINE + prodBoost).times(synergyBonus);
        if (titaniteUnlocked) {
            titaniteProduction = new Decimal(minesCount.titanite).times(TITANITE_PER_MINE + prodBoost).times(synergyBonus);
            const amp = getTitaniteUpgradeEffect('titaniteAmp') || 0;
            titaniteProduction = titaniteProduction.times(1 + amp);
        } else {
            titaniteProduction = new Decimal(0);
        }
    }

    // Bâtiment 1
    if (naniteBuilding1) {
        metalProduction = metalProduction.add(crystalProduction.times(0.5));
    }

    // Application des succès
    crystalProduction = crystalProduction.times(1 + achievementBonuses.crystalProd);
    metalProduction = metalProduction.times(1 + achievementBonuses.metalProd);
    if (deuteriumUnlocked) {
        deuteriumProduction = deuteriumProduction.times(1 + achievementBonuses.deuteriumProd);
    }
    if (titaniteUnlocked) {
        titaniteProduction = titaniteProduction.times(1 + achievementBonuses.titaniteProd);
    }

    // Amplification énergétique
    const ampEnergy = getEnergyUpgradeEffect('amplification') || 1;
    crystalProduction = crystalProduction.times(ampEnergy);
    metalProduction = metalProduction.times(ampEnergy);

    // Consommation / production d'énergie
    if (powerPlantLevel > 0) {
        deuteriumConsumption = getDeuteriumConsumption();
        energyProduction = getEnergyProduction();
    } else {
        deuteriumConsumption = new Decimal(0);
        energyProduction = new Decimal(0);
    }
}

// --- Formatage des nombres ---
function formatNumber(dec, precision = 2) {
    if (dec == null) return "0";
    if (!(dec instanceof Decimal)) {
        try { dec = new Decimal(dec); } catch (e) { return "0"; }
    }
    if (dec.lt(1000)) return dec.toFixed(0);

    if (numberNotation === 'scientific') {
        let exp = dec.toExponential(precision);
        exp = exp.replace(/e\+/, 'e');
        return exp;
    }

    // Notation standard avec suffixes
    const suffixes = ['', 'k', 'M', 'G', 'T', 'P', 'E', 'Z', 'Y'];
    const log10 = dec.log10();
    let tier = Math.floor(log10 / 3);
    if (tier <= 0) tier = 0;
    if (tier >= suffixes.length) return dec.toExponential(precision);
    const scale = Decimal.pow(10, tier * 3);
    const scaled = dec.div(scale);
    const intPartLength = Math.floor(scaled.log10()) + 1;
    const finalPrecision = Math.max(0, precision - (intPartLength > 1 ? 0 : 1));
    return scaled.toFixed(finalPrecision) + suffixes[tier];
}

// --- Offline progress ---
const OFFLINE_PROGRESS_MAX_MS = 8 * 60 * 60 * 1000; // cap at 8 hours
const OFFLINE_STEP_MS = 1000; // simulation step (1 second)
let offlineProgressSummary = null; // gains summary, set on load
let lastOfflineElapsedMs = 0; // ms elapsed since last save

function applyOfflineProgress() {
    const elapsed = Math.min(lastOfflineElapsedMs, OFFLINE_PROGRESS_MAX_MS);
    lastOfflineElapsedMs = 0;
    offlineProgressSummary = null;
    if (elapsed < 1000) return null; // ignore absences under 1 second

    const start = {
        crystal: resources.crystal,
        metal: resources.metal,
        deuterium: resources.deuterium,
        energy: resources.energy,
        titanite: resources.titanite
    };

    let t = 0;
    while (t < elapsed) {
        const dtMs = Math.min(OFFLINE_STEP_MS, elapsed - t);
        const dt = dtMs / 1000;
        t += dtMs;

        // Production (mirrors the game loop)
        resources.crystal = resources.crystal.add(crystalProduction.times(dt));
        resources.metal = resources.metal.add(metalProduction.times(dt));
        if (deuteriumUnlocked) {
            resources.deuterium = resources.deuterium.add(deuteriumProduction.times(dt));
            resources.deuterium = Decimal.min(resources.deuterium, getMaxDeuterium());
            if (powerPlantLevel > 0) {
                const consume = deuteriumConsumption.times(dt);
                const actual = Decimal.min(resources.deuterium, consume);
                resources.deuterium = resources.deuterium.sub(actual);
                if (actual.gt(0)) {
                    const ratio = actual.div(consume);
                    resources.energy = resources.energy.add(energyProduction.times(dt).times(ratio));
                }
                resources.energy = Decimal.min(resources.energy, getMaxEnergy());
            }
        }
        if (titaniteUnlocked) {
            resources.titanite = resources.titanite.add(titaniteProduction.times(dt));
        }

        totalProduced.crystal += crystalProduction.times(dt).toNumber();
        totalProduced.metal += metalProduction.times(dt).toNumber();
        if (deuteriumUnlocked) totalProduced.deuterium += deuteriumProduction.times(dt).toNumber();
        if (titaniteUnlocked) totalProduced.titanite += titaniteProduction.times(dt).toNumber();

        processAutomations(t);
    }

    // Reset automation clocks to the game-loop time scale
    automations.forEach(a => { a.lastTick = 0; });

    offlineProgressSummary = {
        seconds: elapsed / 1000,
        crystal: resources.crystal.sub(start.crystal),
        metal: resources.metal.sub(start.metal),
        deuterium: resources.deuterium.sub(start.deuterium),
        energy: resources.energy.sub(start.energy),
        titanite: resources.titanite.sub(start.titanite)
    };
    return offlineProgressSummary;
}

// --- Sauvegarde ---
function getSaveData() {
    return {
        resources: {
            crystal: resources.crystal.toString(),
            metal: resources.metal.toString(),
            deuterium: resources.deuterium.toString(),
            energy: resources.energy.toString(),
            titanite: resources.titanite.toString()
        },
        minesCount: { ...minesCount },
        deuteriumUnlocked,
        deuteriumStorageLevel,
        powerPlantLevel,
        titaniteUnlocked,
        upgrades: upgradesData.map(up => ({ id: up.id, level: up.level, deuteriumBoostLevel: up.deuteriumBoostLevel })),
        energyUpgrades: energyUpgradesData.map(eu => ({ id: eu.id, level: eu.level })),
        titaniteUpgrades: titaniteUpgradesData.map(tu => ({ id: tu.id, level: tu.level })),
        automations: automations.map(a => ({ id: a.id, unlocked: a.unlocked, active: a.active })),
        achievements: getAchievementsSaveData(),
        naniteUnlocked,
        nanitePlantLevel,
        naniteBuilding1,
        naniteBuilding2,
        naniteBuilding3,
        spaceTabUnlocked,
        numberNotation,
        spaceFleetSize,
        spaceMiningSpeedLevel,
        spaceTravelSpeedLevel,
        spaceLootBonusLevel,
        spaceDeuteriumDiscountLevel,
        missionState: missionState ? {...missionState} : null,
        totalAsteroidsMined,
        timestamp: Date.now()
    };
}

function loadSaveData(data) {
    if (!data) return false;
    try {
        resources.crystal = new Decimal(data.resources.crystal);
        resources.metal = new Decimal(data.resources.metal);
        resources.deuterium = new Decimal(data.resources.deuterium || 0);
        resources.energy = new Decimal(data.resources.energy || 0);
        resources.titanite = new Decimal(data.resources.titanite || 0);
        Object.assign(minesCount, data.minesCount || { crystal: 0, metal: 0, deuterium: 0, titanite: 0 });
        deuteriumUnlocked = data.deuteriumUnlocked || false;
        deuteriumStorageLevel = data.deuteriumStorageLevel || 1;
        powerPlantLevel = data.powerPlantLevel || 0;
        titaniteUnlocked = data.titaniteUnlocked || false;

        if (Array.isArray(data.upgrades)) {
            data.upgrades.forEach(saved => {
                const up = upgradesData.find(u => u.id === saved.id);
                if (up) {
                    up.level = saved.level || 0;
                    up.deuteriumBoostLevel = saved.deuteriumBoostLevel || 0;
                }
            });
        }
        if (Array.isArray(data.energyUpgrades)) {
            data.energyUpgrades.forEach(saved => {
                const eu = energyUpgradesData.find(u => u.id === saved.id);
                if (eu) eu.level = saved.level || 0;
            });
        }
        if (Array.isArray(data.titaniteUpgrades)) {
            data.titaniteUpgrades.forEach(saved => {
                const tu = titaniteUpgradesData.find(u => u.id === saved.id);
                if (tu) tu.level = saved.level || 0;
            });
        }
        recalcProduction();
        resources.energy = Decimal.min(resources.energy, getMaxEnergy());
        resources.deuterium = Decimal.min(resources.deuterium, getMaxDeuterium());
        if (Array.isArray(data.automations)) {
            data.automations.forEach(saved => {
                const a = automations.find(auto => auto.id === saved.id);
                if (a) { a.unlocked = saved.unlocked || false; a.active = saved.active || false; }
            });
        }
        if (data.achievements) loadAchievementsData(data.achievements);
        naniteUnlocked = data.naniteUnlocked || false;
        nanitePlantLevel = data.nanitePlantLevel || 0;
        naniteBuilding1 = data.naniteBuilding1 || false;
        naniteBuilding2 = data.naniteBuilding2 || false;
        naniteBuilding3 = data.naniteBuilding3 || false;
        spaceTabUnlocked = data.spaceTabUnlocked || false;
        if (data.numberNotation) numberNotation = data.numberNotation;
        spaceFleetSize = data.spaceFleetSize || 0;
        spaceMiningSpeedLevel = data.spaceMiningSpeedLevel || 0;
        spaceTravelSpeedLevel = data.spaceTravelSpeedLevel || 0;
        spaceLootBonusLevel = data.spaceLootBonusLevel || 0;
        spaceDeuteriumDiscountLevel = data.spaceDeuteriumDiscountLevel || 0;
        if (data.missionState) {
            missionState = data.missionState;
        } else {
            missionState = null;
        }
        totalAsteroidsMined = data.totalAsteroidsMined || 0;
        return true;
    } catch (e) {
        console.error(e);
        return false;
    }
}

function saveToLocalStorage() {
    localStorage.setItem('minesHexSave', JSON.stringify(getSaveData()));
}

function loadFromLocalStorage() {
    const saved = localStorage.getItem('minesHexSave');
    if (!saved) return false;
    let data;
    try { data = JSON.parse(saved); } catch (e) { return false; }
    const ok = loadSaveData(data);
    if (ok) {
        lastOfflineElapsedMs = data.timestamp ? Math.max(0, Date.now() - data.timestamp) : 0;
    }
    return ok;
}

function resetGame() {
    resources.crystal = new Decimal(10);
    resources.metal = new Decimal(10);
    resources.deuterium = new Decimal(0);
    resources.energy = new Decimal(0);
    resources.titanite = new Decimal(0);
    minesCount.crystal = 0;
    minesCount.metal = 0;
    minesCount.deuterium = 0;
    minesCount.titanite = 0;
    deuteriumUnlocked = false;
    deuteriumStorageLevel = 1;
    powerPlantLevel = 0;
    titaniteUnlocked = false;
    upgradesData.forEach(up => { up.level = 0; up.deuteriumBoostLevel = 0; });
    energyUpgradesData.forEach(eu => eu.level = 0);
    titaniteUpgradesData.forEach(tu => tu.level = 0);
    localStorage.removeItem('minesHexSave');
    automations.forEach(a => { a.unlocked = false; a.active = false; a.lastTick = 0; });
    naniteUnlocked = false;
    nanitePlantLevel = 0;
    naniteBuilding1 = false;
    naniteBuilding2 = false;
    naniteBuilding3 = false;
    spaceTabUnlocked = false;
    numberNotation = 'standard';
    spaceFleetSize = 0;
    spaceMiningSpeedLevel = 0;
    spaceTravelSpeedLevel = 0;
    spaceLootBonusLevel = 0;
    spaceDeuteriumDiscountLevel = 0;
    missionState = null;
    totalAsteroidsMined = 0;
    resetAchievements();
    recalcProduction();
}