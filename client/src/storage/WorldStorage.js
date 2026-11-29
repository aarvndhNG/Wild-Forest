const WORLDS_KEY = 'wild_forest_saved_worlds_v1';

export function listSavedWorlds() {
  try {
    return JSON.parse(localStorage.getItem(WORLDS_KEY) || '[]');
  } catch {
    return [];
  }
}

export function saveWorldState(worldData) {
  const worlds = listSavedWorlds().filter((w) => w.id !== worldData.id);
  worlds.unshift({
    ...worldData,
    updatedAt: Date.now(),
  });
  localStorage.setItem(WORLDS_KEY, JSON.stringify(worlds.slice(0, 10)));
}

export function deleteSavedWorld(id) {
  const worlds = listSavedWorlds().filter((w) => w.id !== id);
  localStorage.setItem(WORLDS_KEY, JSON.stringify(worlds));
}

export function exportWorldJson(worldData) {
  const blob = new Blob([JSON.stringify(worldData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `wild-forest-${worldData.seed || 'save'}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
