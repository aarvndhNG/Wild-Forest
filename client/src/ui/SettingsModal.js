import { DEFAULT_SETTINGS, resetSettings, saveSettings } from './SettingsStore.js';

/**
 * Renders the 6-tab Settings modal (Graphics, Audio, Gameplay, Controls, Network, Interface)
 * and persists changes to localStorage.
 */
export class SettingsModal {
  constructor(settings, onApply, onSaveExportWorld) {
    this.settings = settings;
    this.onApply = onApply;
    this.onSaveExportWorld = onSaveExportWorld;
    this.activeTab = 'graphics';

    this.overlay = document.getElementById('settings-overlay');
    this.body = document.getElementById('settings-body');

    document.querySelectorAll('#settings-tabs .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#settings-tabs .tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeTab = btn.dataset.tab;
        this.render();
      });
    });

    document.getElementById('btn-settings-close').addEventListener('click', () => this.close());
    document.getElementById('btn-reset-settings').addEventListener('click', () => {
      const fresh = resetSettings();
      Object.assign(this.settings, fresh);
      this.onApply(this.settings);
      this.render();
    });
    document.getElementById('btn-save-world').addEventListener('click', () => {
      this.onSaveExportWorld?.();
    });
  }

  open() {
    document.exitPointerLock?.();
    this.overlay.hidden = false;
    this.render();
  }

  close() {
    this.overlay.hidden = true;
    saveSettings(this.settings);
    this.onApply(this.settings);
  }

  addSelect(label, obj, key, options) {
    const row = document.createElement('div');
    row.className = 'setting-row';
    row.innerHTML = `<label>${label}</label>`;
    const sel = document.createElement('select');
    for (const [val, text] of options) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = text;
      if (String(obj[key]) === String(val)) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => {
      obj[key] = Number.isNaN(Number(sel.value)) || sel.value === '' ? sel.value : Number(sel.value);
      saveSettings(this.settings);
      this.onApply(this.settings);
    });
    row.appendChild(sel);
    this.body.appendChild(row);
  }

  addToggle(label, obj, key) {
    const row = document.createElement('label');
    row.className = 'inline-check';
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = Boolean(obj[key]);
    chk.addEventListener('change', () => {
      obj[key] = chk.checked;
      saveSettings(this.settings);
      this.onApply(this.settings);
    });
    row.append(chk, document.createTextNode(label));
    this.body.appendChild(row);
  }

  addRange(label, obj, key, min, max, step) {
    const row = document.createElement('div');
    row.className = 'setting-row';
    const lbl = document.createElement('label');
    lbl.textContent = `${label}: ${obj[key]}`;
    const inp = document.createElement('input');
    inp.type = 'range';
    inp.min = min;
    inp.max = max;
    inp.step = step;
    inp.value = obj[key];
    inp.addEventListener('input', () => {
      obj[key] = Number(inp.value);
      lbl.textContent = `${label}: ${obj[key]}`;
      saveSettings(this.settings);
      this.onApply(this.settings);
    });
    row.append(lbl, inp);
    this.body.appendChild(row);
  }

  render() {
    this.body.innerHTML = '';
    const s = this.settings;

    if (this.activeTab === 'graphics') {
      this.addSelect('Preset', s.graphics, 'preset', [
        ['auto', 'Auto'],
        ['low', 'Low'],
        ['medium', 'Medium'],
        ['high', 'High'],
        ['ultra', 'Ultra'],
      ]);
      this.addRange('Render Scale', s.graphics, 'renderScale', 0.5, 1.5, 0.1);
      this.addRange('View Distance (Chunks)', s.graphics, 'viewDistance', 2, 4, 1);
      this.addRange('Grass Density', s.graphics, 'grassDensity', 0, 1, 0.1);
      this.addSelect('FPS Cap', s.graphics, 'fpsCap', [
        ['0', 'Uncapped'],
        ['30', '30 FPS'],
        ['60', '60 FPS'],
        ['120', '120 FPS'],
      ]);
      this.addToggle('Dynamic Shadows', s.graphics, 'shadows');
      this.addToggle('Bloom Post-Processing', s.graphics, 'postProcessing');
    } else if (this.activeTab === 'audio') {
      this.addRange('Master Volume', s.audio, 'master', 0, 1, 0.05);
      this.addRange('Effects Volume', s.audio, 'effects', 0, 1, 0.05);
      this.addToggle('Enable Music', s.audio, 'musicEnabled');
      this.addRange('Music Volume', s.audio, 'music', 0, 1, 0.05);
      this.addRange('Chat Ping Volume', s.audio, 'chat', 0, 1, 0.05);
    } else if (this.activeTab === 'gameplay') {
      this.addToggle('Hunger', s.gameplay, 'hungerEnabled');
      this.addToggle('Thirst', s.gameplay, 'thirstEnabled');
      this.addToggle('Temperature', s.gameplay, 'temperatureEnabled');
      this.addToggle('Stamina', s.gameplay, 'staminaEnabled');
      this.addToggle('Enemies', s.gameplay, 'enemiesEnabled');
      this.addToggle('PvP', s.gameplay, 'pvp');
      this.addToggle('Lose Items on Death', s.gameplay, 'loseItemsOnDeath');
      this.addSelect('Difficulty', s.gameplay, 'difficulty', [
        ['easy', 'Easy'],
        ['normal', 'Normal'],
        ['hard', 'Hard'],
      ]);
      this.addRange('Day Length (sec)', s.gameplay, 'dayLengthSeconds', 120, 600, 30);
      this.addSelect('Camera Mode', s.gameplay, 'cameraMode', [
        ['third', 'Third-Person'],
        ['first', 'First-Person'],
      ]);
      this.addSelect('Units', s.gameplay, 'units', [
        ['metric', 'Metric (°C / km/h)'],
        ['imperial', 'Imperial (°F / mph)'],
      ]);
    } else if (this.activeTab === 'controls') {
      this.addRange('Look Sensitivity', s.controls, 'sensitivity', 0.4, 2.5, 0.1);
      this.addToggle('Invert Y-Axis', s.controls, 'invertY');
      this.addToggle('Gamepad Support', s.controls, 'gamepadEnabled');
      this.addSelect('Touch Controls', s.controls, 'touchControls', [
        ['auto', 'Auto (Touch Devices)'],
        ['on', 'Always On'],
        ['off', 'Always Off'],
      ]);
      this.addToggle('Floating Joystick', s.controls, 'floatingJoystick');
      this.addToggle('Auto-Sprint on Edge', s.controls, 'autoSprint');
      this.addRange('Touch Button Size', s.controls, 'touchSize', 0.8, 1.3, 0.05);
      this.addRange('Touch Opacity', s.controls, 'touchOpacity', 0.4, 1.0, 0.05);
      this.addSelect('Touch Layout', s.controls, 'touchLayout', [
        ['default', 'Default'],
        ['compact', 'Compact'],
        ['lefty', 'Left-Handed'],
      ]);
      for (const [action, keyCode] of Object.entries(s.controls.bindings)) {
        const row = document.createElement('div');
        row.className = 'setting-row';
        row.innerHTML = `<label>Key: ${action}</label>`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-mini';
        btn.textContent = keyCode;
        btn.addEventListener('click', () => {
          btn.textContent = 'Press any key...';
          window.addEventListener('keydown', (e) => {
            e.preventDefault();
            s.controls.bindings[action] = e.code;
            saveSettings(s);
            this.render();
          }, { once: true });
        });
        row.appendChild(btn);
        this.body.appendChild(row);
      }
    } else if (this.activeTab === 'network') {
      this.addToggle('Show Ping & FPS', s.network, 'showPerf');
      this.addToggle('LAN Mode', s.network, 'lanMode');
      this.addRange('Sim Latency (ms)', s.network, 'simLatency', 0, 300, 10);
      this.addRange('Sim Jitter (ms)', s.network, 'simJitter', 0, 100, 5);
      this.addRange('Sim Packet Loss (%)', s.network, 'simLoss', 0, 30, 1);
      const row = document.createElement('div');
      row.className = 'setting-row';
      row.innerHTML = '<label>Region / Server URL</label>';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = s.network.serverUrl || '';
      inp.placeholder = 'Default (same origin)';
      inp.addEventListener('change', () => {
        s.network.serverUrl = inp.value.trim();
        saveSettings(s);
      });
      row.appendChild(inp);
      this.body.appendChild(row);
    } else if (this.activeTab === 'ui') {
      this.addSelect('HUD Size', s.ui, 'hudSize', [
        ['small', 'Small'],
        ['normal', 'Normal'],
        ['large', 'Large'],
      ]);
      this.addToggle('Show Minimap', s.ui, 'minimap');
      this.addToggle('Show Crosshair', s.ui, 'crosshair');
      this.addSelect('Colorblind Filter', s.ui, 'colorblind', [
        ['none', 'None'],
        ['protanopia', 'Protanopia'],
        ['deuteranopia', 'Deuteranopia'],
        ['tritanopia', 'Tritanopia'],
      ]);
      this.addToggle('High Contrast HUD', s.ui, 'highContrast');
    }
  }
}
