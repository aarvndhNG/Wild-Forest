const WAKEUP_TIPS = [
  'Tip: Gather wood & stone early to craft a campfire before nightfall.',
  'Tip: Night Stalkers emerge after sunset — keep a torch or spear handy.',
  'Tip: Sprint drains stamina; push the touch stick gently to conserve energy.',
  'Tip: Boats let you cross rivers and escape the island in Escape mode.',
  'Tip: Press C (or Menu -> Craft) to build shelters, chests, and tools.',
];

export class HudFeedback {
  constructor() {
    this.hud = document.getElementById('hud');
    this.toastStack = document.getElementById('toast-stack');
    this.wakeupProgress = document.getElementById('wakeup-progress');
    this.wakeupTip = document.getElementById('wakeup-tip');
    this.barHp = document.getElementById('bar-hp');
    this.barHpGhost = document.getElementById('bar-hp-ghost');
    this.lowHpVignette = document.getElementById('low-hp-vignette');
    this.barHunger = document.getElementById('bar-hunger');
    this.barThirst = document.getElementById('bar-thirst');
    this.barStamina = document.getElementById('bar-stamina');
    this.hudTemp = document.getElementById('hud-temp');
    this.hudClock = document.getElementById('hud-clock');
    this.clockIcon = document.getElementById('clock-icon');
    this.hudWeather = document.getElementById('hud-weather');
    this.weatherBanner = document.getElementById('weather-banner');

    this.prevHp = 100;
    this.lastWeather = 'clear';
    this.weatherBannerTimer = null;
    this.wakeupInterval = null;
  }

  resetHp() {
    this.prevHp = 100;
  }

  showToast(msg) {
    if (!this.toastStack) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    this.toastStack.appendChild(el);
    while (this.toastStack.children.length > 4) {
      this.toastStack.firstElementChild.remove();
    }
    setTimeout(() => {
      el.classList.add('toast-leaving');
      setTimeout(() => el.remove(), 160);
    }, 2200);
  }

  spawnPickupFly(label) {
    if (!this.hud || this.hud.hidden) return;
    const el = document.createElement('div');
    el.className = 'pickup-fly';
    el.textContent = label;
    this.hud.appendChild(el);
    setTimeout(() => el.remove(), 780);
  }

  startWakeupProgress() {
    this.stopWakeupProgress();
    let pct = 14;
    let tipIdx = 0;
    if (this.wakeupProgress) this.wakeupProgress.style.width = `${pct}%`;
    if (this.wakeupTip) this.wakeupTip.textContent = WAKEUP_TIPS[0];
    this.wakeupInterval = setInterval(() => {
      pct = Math.min(92, pct + 7);
      if (this.wakeupProgress) this.wakeupProgress.style.width = `${pct}%`;
      if (pct % 21 === 0 && this.wakeupTip) {
        tipIdx = (tipIdx + 1) % WAKEUP_TIPS.length;
        this.wakeupTip.textContent = WAKEUP_TIPS[tipIdx];
      }
    }, 900);
  }

  stopWakeupProgress() {
    if (this.wakeupInterval) {
      clearInterval(this.wakeupInterval);
      this.wakeupInterval = null;
    }
    if (this.wakeupProgress) this.wakeupProgress.style.width = '100%';
  }

  updateVitals(survival, units, onHurt) {
    if (survival.hp < this.prevHp - 0.5) {
      this.hud?.classList.remove('hud-shake');
      void this.hud?.offsetWidth;
      this.hud?.classList.add('hud-shake');
      onHurt?.();
    }
    this.prevHp = survival.hp;
    if (this.barHp) this.barHp.style.width = `${survival.hp}%`;
    if (this.barHpGhost) this.barHpGhost.style.width = `${survival.hp}%`;
    if (this.lowHpVignette) this.lowHpVignette.hidden = !(survival.hp <= 30 && survival.alive);
    if (this.barHunger) this.barHunger.style.width = `${survival.hunger}%`;
    if (this.barThirst) this.barThirst.style.width = `${survival.thirst}%`;
    if (this.barStamina) this.barStamina.style.width = `${survival.stamina}%`;
    if (this.hudTemp) {
      this.hudTemp.textContent = units === 'imperial'
        ? `${((survival.temperature * 9) / 5 + 32).toFixed(1)}°F`
        : `${survival.temperature.toFixed(1)}°C`;
    }
  }

  updateClockAndWeather(worldTime, weather) {
    const hrs = Math.floor(worldTime);
    const mins = Math.floor((worldTime - hrs) * 60);
    if (this.hudClock) {
      this.hudClock.textContent = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
    }
    const isNight = hrs < 6 || hrs >= 19;
    if (this.clockIcon) {
      this.clockIcon.classList.toggle('is-night', isNight);
      const useEl = this.clockIcon.querySelector('use');
      if (useEl) useEl.setAttribute('href', isNight ? '#icon-moon' : '#icon-sun');
    }
    if (this.hudWeather) this.hudWeather.textContent = weather.toUpperCase();
    if (weather !== this.lastWeather) {
      this.lastWeather = weather;
      if (this.weatherBanner) {
        this.weatherBanner.textContent = `WEATHER: ${weather.toUpperCase()}`;
        this.weatherBanner.hidden = false;
        clearTimeout(this.weatherBannerTimer);
        this.weatherBannerTimer = setTimeout(() => { this.weatherBanner.hidden = true; }, 2800);
      }
    }
  }
}
