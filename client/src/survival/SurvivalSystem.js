import { GAME_MODES, ISLAND_RADIUS, WATER_LEVEL } from '../../../shared/protocol.js';
import { getTerrainHeight } from '../../../shared/worldMath.js';

export const SURVIVAL_ITEMS = {
  wood: { id: 'wood', name: 'Wood', icon: '🪵' },
  stone: { id: 'stone', name: 'Stone', icon: '🪨' },
  plant: { id: 'plant', name: 'Herbs', icon: '🌿' },
  berry: { id: 'berry', name: 'Berries', icon: '🫐', edible: true, hunger: 16, thirst: 6, hp: 4 },
  raw_meat: { id: 'raw_meat', name: 'Raw Meat', icon: '🥩', edible: true, hunger: 12, thirst: 0, hp: -5 },
  cooked_meat: { id: 'cooked_meat', name: 'Cooked Meat', icon: '🍖', edible: true, hunger: 45, thirst: 0, hp: 20 },
  raw_fish: { id: 'raw_fish', name: 'Raw Fish', icon: '🐟', edible: true, hunger: 14, thirst: 0, hp: 0 },
  cooked_fish: { id: 'cooked_fish', name: 'Cooked Fish', icon: '🍣', edible: true, hunger: 38, thirst: 4, hp: 15 },
  axe: { id: 'axe', name: 'Stone Axe', icon: '🪓', tool: 'axe' },
  pick: { id: 'pick', name: 'Stone Pick', icon: '⛏️', tool: 'pick' },
  spear: { id: 'spear', name: 'Spear', icon: '🔱', tool: 'spear' },
  rod: { id: 'rod', name: 'Fishing Rod', icon: '🎣', tool: 'rod' },
  bandage: { id: 'bandage', name: 'Bandage', icon: '🩹', edible: true, hunger: 0, thirst: 0, hp: 35 },
  fuel_can: { id: 'fuel_can', name: 'Fuel Can', icon: '⛽', refuel: 55 },
  boat_part: { id: 'boat_part', name: 'Boat Part', icon: '⚙️' },
  campfire: { id: 'campfire', name: 'Campfire', icon: '🔥', placeable: 'campfire' },
  foundation: { id: 'foundation', name: 'Foundation', icon: '🟫', placeable: 'foundation' },
  wall: { id: 'wall', name: 'Wood Wall', icon: '🧱', placeable: 'wall' },
  roof: { id: 'roof', name: 'Wood Roof', icon: '🏠', placeable: 'roof' },
  door: { id: 'door', name: 'Wood Door', icon: '🚪', placeable: 'door' },
  chest: { id: 'chest', name: 'Storage Chest', icon: '🧰', placeable: 'chest' },
};

export const SURVIVAL_RECIPES = [
  { id: 'axe', name: 'Stone Axe', inputs: { wood: 3, stone: 2 }, out: 'axe' },
  { id: 'pick', name: 'Stone Pick', inputs: { wood: 3, stone: 3 }, out: 'pick' },
  { id: 'spear', name: 'Hunter Spear', inputs: { wood: 4, stone: 2 }, out: 'spear' },
  { id: 'rod', name: 'Fishing Rod', inputs: { wood: 3, plant: 2 }, out: 'rod' },
  { id: 'bandage', name: 'Bandage (+35 HP)', inputs: { plant: 3 }, out: 'bandage' },
  { id: 'fuel_can', name: 'Bio-Fuel Can', inputs: { wood: 3, plant: 3 }, out: 'fuel_can' },
  { id: 'campfire', name: 'Campfire', inputs: { wood: 5, stone: 3 }, out: 'campfire' },
  { id: 'cooked_meat', name: 'Cooked Meat (Fire)', inputs: { raw_meat: 1 }, out: 'cooked_meat', needsFire: true },
  { id: 'cooked_fish', name: 'Cooked Fish (Fire)', inputs: { raw_fish: 1 }, out: 'cooked_fish', needsFire: true },
  { id: 'foundation', name: 'Wood Foundation', inputs: { wood: 4 }, out: 'foundation' },
  { id: 'wall', name: 'Wood Wall', inputs: { wood: 3 }, out: 'wall' },
  { id: 'roof', name: 'Wood Roof', inputs: { wood: 3 }, out: 'roof' },
  { id: 'door', name: 'Wood Door', inputs: { wood: 4 }, out: 'door' },
  { id: 'chest', name: 'Storage Chest', inputs: { wood: 6, stone: 1 }, out: 'chest' },
  { id: 'boat_part', name: 'Escape Boat Part', inputs: { wood: 6, stone: 4, plant: 2 }, out: 'boat_part' },
];

const STORY_MISSIONS = [
  { id: 'm1', label: 'Gather 4 Wood & 2 Stone', check: (s) => (s.inventory.wood || 0) >= 4 && (s.inventory.stone || 0) >= 2 },
  { id: 'm2', label: 'Craft & Place a Campfire', check: (s) => s.placedCampfire },
  { id: 'm3', label: 'Craft a Spear & Hunt 1 Animal', check: (s) => (s.inventory.spear || 0) >= 1 && s.hunts >= 1 },
  { id: 'm4', label: 'Build a Shelter Wall', check: (s) => s.placedStructure },
  { id: 'm5', label: 'Craft 1 Escape Boat Part to Call Rescue', check: (s) => (s.inventory.boat_part || 0) >= 1 },
];

/**
 * Manages player survival needs (HP, hunger, thirst, stamina, temperature),
 * inventory, atomic crafting, and game-mode objectives.
 */
export class SurvivalSystem {
  constructor(modeId = 'survival', settings = {}) {
    this.mode = GAME_MODES[modeId] || GAME_MODES.survival;
    this.settings = {
      hungerEnabled: settings.hungerEnabled ?? this.mode.hungerEnabled,
      thirstEnabled: settings.thirstEnabled ?? this.mode.thirstEnabled,
      temperatureEnabled: settings.temperatureEnabled ?? this.mode.temperatureEnabled,
      staminaEnabled: settings.staminaEnabled ?? true,
      loseItemsOnDeath: settings.loseItemsOnDeath ?? false,
      permadeath: this.mode.permadeath,
    };

    this.hp = 100;
    this.hunger = 100;
    this.thirst = 100;
    this.stamina = 100;
    this.temperature = 37.0;
    this.alive = true;
    this.escaped = false;

    this.inventory = { berry: 3, wood: 4, stone: 2 };
    this.hotbar = ['axe', 'spear', 'berry', 'cooked_meat', 'campfire', 'wall'];
    this.selectedSlot = 0;

    this.hunts = 0;
    this.placedCampfire = false;
    this.placedStructure = false;
    this.storyStep = 0;
  }

  getEquippedItem() {
    return this.hotbar[this.selectedSlot] || null;
  }

  addItem(itemId, count = 1) {
    this.inventory[itemId] = (this.inventory[itemId] || 0) + count;
  }

  craft(recipeId, nearCampfire = false) {
    const recipe = SURVIVAL_RECIPES.find((r) => r.id === recipeId);
    if (!recipe) return { ok: false, reason: 'Unknown recipe' };
    if (recipe.needsFire && !nearCampfire) return { ok: false, reason: 'Stand near a Campfire' };

    for (const [k, qty] of Object.entries(recipe.inputs)) {
      if ((this.inventory[k] || 0) < qty) return { ok: false, reason: `Need ${qty} ${k}` };
    }
    for (const [k, qty] of Object.entries(recipe.inputs)) {
      this.inventory[k] -= qty;
      if (this.inventory[k] <= 0) delete this.inventory[k];
    }
    this.addItem(recipe.out, 1);
    return { ok: true, item: recipe.out, name: recipe.name };
  }

  useSelected(playerPos, seed, nearCampfire, activeVehicle, onPlaceStructure) {
    const id = this.getEquippedItem();
    if (!id || !(this.inventory[id] > 0)) return { used: false };
    const item = SURVIVAL_ITEMS[id];
    if (!item) return { used: false };

    if (item.edible) {
      this.inventory[id] -= 1;
      if (this.inventory[id] <= 0) delete this.inventory[id];
      this.hunger = Math.min(100, this.hunger + (item.hunger || 0));
      this.thirst = Math.min(100, this.thirst + (item.thirst || 0));
      this.hp = Math.max(1, Math.min(100, this.hp + (item.hp || 0)));
      return { used: true, msg: `Used ${item.name}` };
    }

    if (item.refuel && activeVehicle) {
      this.inventory[id] -= 1;
      if (this.inventory[id] <= 0) delete this.inventory[id];
      activeVehicle.fuel = Math.min(100, (activeVehicle.fuel || 0) + item.refuel);
      return { used: true, msg: `Refueled (+${item.refuel}%)` };
    }

    if (item.placeable && onPlaceStructure) {
      this.inventory[id] -= 1;
      if (this.inventory[id] <= 0) delete this.inventory[id];
      if (item.placeable === 'campfire') this.placedCampfire = true;
      else this.placedStructure = true;
      onPlaceStructure(item.placeable);
      return { used: true, msg: `Placed ${item.name}` };
    }

    if (item.tool === 'rod') {
      const h = getTerrainHeight(seed, playerPos.x, playerPos.z);
      if (h < WATER_LEVEL + 1.2) {
        this.addItem('raw_fish', 1);
        return { used: true, msg: 'Caught a Raw Fish!' };
      }
      return { used: false, msg: 'Stand near water to fish' };
    }

    return { used: false };
  }

  drinkNearWater(playerPos, seed) {
    const h = getTerrainHeight(seed, playerPos.x, playerPos.z);
    if (h < WATER_LEVEL + 1.1) {
      this.thirst = Math.min(100, this.thirst + 35);
      return true;
    }
    return false;
  }

  update(dt, { isSprinting, inWater, oxygen = 100, worldTime, weather, nearCampfire, playerPos, onBoat }) {
    if (!this.alive) return;

    const isNight = worldTime >= 19 || worldTime < 5.5;
    const harshMult = this.mode.id === 'hardcore' ? 1.5 : 1.0;

    if (this.settings.staminaEnabled) {
      if (isSprinting || inWater) {
        this.stamina = Math.max(0, this.stamina - (inWater ? 6 : 11) * dt);
      } else {
        this.stamina = Math.min(100, this.stamina + 14 * dt);
      }
    } else {
      this.stamina = 100;
    }

    if (this.settings.hungerEnabled) {
      this.hunger = Math.max(0, this.hunger - 0.35 * harshMult * dt);
    }
    if (this.settings.thirstEnabled) {
      this.thirst = Math.max(0, this.thirst - 0.5 * harshMult * dt);
    }

    if (this.settings.temperatureEnabled) {
      let targetTemp = isNight ? 33.5 : 37.0;
      if (weather === 'rain' || weather === 'storm') targetTemp -= 1.8;
      if (weather === 'snow') targetTemp -= 3.2;
      if (inWater) targetTemp -= 2.2;
      if (nearCampfire) targetTemp = 37.5;
      this.temperature += (targetTemp - this.temperature) * Math.min(1, dt * 0.25);
    } else {
      this.temperature = 37.0;
    }

    // Gradual attrition when needs are empty or drowning
    if (this.hunger <= 0) this.hp -= 1.2 * dt;
    if (this.thirst <= 0) this.hp -= 1.5 * dt;
    if (this.temperature < 34.2) this.hp -= 1.4 * dt;
    if (oxygen <= 0) this.hp -= 8.0 * dt;

    if (this.hunger > 60 && this.thirst > 50 && this.temperature >= 35.5 && this.hp < 100) {
      this.hp = Math.min(100, this.hp + 0.8 * dt);
    }

    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
    }

    // Story progression
    if (this.mode.id === 'story' && this.storyStep < STORY_MISSIONS.length) {
      if (STORY_MISSIONS[this.storyStep].check(this)) {
        this.storyStep += 1;
      }
    }

    // Escape the Island win check
    if (this.mode.id === 'escape' && onBoat && (this.inventory.boat_part || 0) >= 4) {
      if (Math.hypot(playerPos.x, playerPos.z) > ISLAND_RADIUS + 18) {
        this.escaped = true;
      }
    }
  }

  getObjectiveText() {
    if (this.mode.id === 'escape') {
      const parts = this.inventory.boat_part || 0;
      return parts >= 4
        ? 'Sail the Boat past the island reef to escape!'
        : `Escape Goal: Craft Boat Parts (${parts}/4)`;
    }
    if (this.mode.id === 'story') {
      if (this.storyStep >= STORY_MISSIONS.length) return 'All missions complete! Rescue beacon active!';
      return `Mission ${this.storyStep + 1}/5: ${STORY_MISSIONS[this.storyStep].label}`;
    }
    if (this.mode.id === 'peaceful') return 'Peaceful Explore — Build & roam freely';
    if (this.mode.id === 'hardcore') return 'Hardcore — Permadeath enabled';
    return 'Survive the Wild Forest';
  }

  respawn() {
    if (this.settings.permadeath) return false;
    this.hp = 100;
    this.hunger = 80;
    this.thirst = 80;
    this.stamina = 100;
    this.temperature = 37.0;
    this.alive = true;
    if (this.settings.loseItemsOnDeath) {
      this.inventory = { berry: 2, wood: 2 };
    }
    return true;
  }
}
