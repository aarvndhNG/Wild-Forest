import { triggerHaptic } from './InputActions.js';

/**
 * Handles mobile floating/fixed virtual joystick, multi-touch right-side camera look
 * (pointerId-tracked), context-aware action buttons, Wake Lock, Fullscreen, and Gamepad polling.
 */
export class GamepadAndTouch {
  constructor(actions) {
    this.actions = actions;
    this.joy = { x: 0, y: 0, active: false, pointerId: null, originX: 0, originY: 0 };
    this.look = { active: false, pointerId: null, lastX: 0, lastY: 0 };
    this.wakeLock = null;
    this.floatingMode = true;
    this.autoSprint = false;
    this.sensitivity = 1.0;
    this.invertY = false;

    this.mobileControls = document.getElementById('mobile-controls');
    this.joyZone = document.getElementById('touch-joystick');
    this.joyKnob = document.getElementById('touch-knob');
    this.leftTouchArea = document.getElementById('touch-left-zone');

    this.isCoarsePointer = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    this.bindTouchZones();
    this.bindActionButtons();
    this.bindLifecycle();
  }

  applySettings({ touchControls = 'auto', floatingJoystick = true, autoSprint = false, sensitivity = 1.0, invertY = false } = {}) {
    this.floatingMode = Boolean(floatingJoystick);
    this.autoSprint = Boolean(autoSprint);
    this.sensitivity = Number(sensitivity) || 1.0;
    this.invertY = Boolean(invertY);

    const showTouch = touchControls === 'on' || (touchControls === 'auto' && this.isCoarsePointer);
    if (this.mobileControls) {
      this.mobileControls.hidden = !showTouch;
    }
    document.body.classList.toggle('is-touch', showTouch);
  }

  bindTouchZones() {
    const maxR = 44;
    const deadZone = 0.14;

    // Left-half floating joystick (or fixed joystick)
    const startTarget = this.leftTouchArea || this.joyZone;
    if (startTarget && this.joyZone && this.joyKnob) {
      startTarget.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button, input, select')) return;
        if (this.joy.active) return;
        e.preventDefault();
        this.joy.active = true;
        this.joy.pointerId = e.pointerId;
        startTarget.setPointerCapture?.(e.pointerId);

        if (this.floatingMode && startTarget === this.leftTouchArea) {
          this.joy.originX = e.clientX;
          this.joy.originY = e.clientY;
          this.joyZone.style.left = `${e.clientX - 55}px`;
          this.joyZone.style.top = `${e.clientY - 55}px`;
          this.joyZone.style.bottom = 'auto';
        } else {
          const rect = this.joyZone.getBoundingClientRect();
          this.joy.originX = rect.left + rect.width / 2;
          this.joy.originY = rect.top + rect.height / 2;
        }
      });

      const moveJoy = (e) => {
        if (!this.joy.active || e.pointerId !== this.joy.pointerId) return;
        const dx = e.clientX - this.joy.originX;
        const dy = e.clientY - this.joy.originY;
        const dist = Math.hypot(dx, dy);
        const clamped = Math.min(maxR, dist);
        const nx = dist > 0 ? (dx / dist) * clamped : 0;
        const ny = dist > 0 ? (dy / dist) * clamped : 0;

        const rawX = nx / maxR;
        const rawY = ny / maxR;
        const mag = Math.hypot(rawX, rawY);
        this.joy.x = mag < deadZone ? 0 : rawX;
        this.joy.y = mag < deadZone ? 0 : rawY;
        this.joyKnob.style.transform = `translate(${nx}px, ${ny}px)`;
      };

      const resetJoy = (e) => {
        if (e.pointerId !== this.joy.pointerId) return;
        this.joy.active = false;
        this.joy.pointerId = null;
        this.joy.x = 0;
        this.joy.y = 0;
        this.joyKnob.style.transform = 'translate(0px, 0px)';
      };

      startTarget.addEventListener('pointermove', moveJoy);
      startTarget.addEventListener('pointerup', resetJoy);
      startTarget.addEventListener('pointercancel', resetJoy);
    }

    // Multi-touch safe right-side camera look on canvas
    const canvas = document.getElementById('game-canvas');
    if (canvas) {
      canvas.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse') return;
        if (e.pointerId === this.joy.pointerId || this.look.active) return;
        this.look.active = true;
        this.look.pointerId = e.pointerId;
        this.look.lastX = e.clientX;
        this.look.lastY = e.clientY;
      });
      window.addEventListener('pointermove', (e) => {
        if (!this.look.active || e.pointerId !== this.look.pointerId) return;
        const dx = e.clientX - this.look.lastX;
        const dy = e.clientY - this.look.lastY;
        this.look.lastX = e.clientX;
        this.look.lastY = e.clientY;
        const ySign = this.invertY ? -1 : 1;
        this.actions.lookDX += dx * 0.0045 * this.sensitivity;
        this.actions.lookDY += dy * 0.0035 * this.sensitivity * ySign;
      });
      const endLook = (e) => {
        if (e.pointerId === this.look.pointerId) {
          this.look.active = false;
          this.look.pointerId = null;
        }
      };
      window.addEventListener('pointerup', endLook);
      window.addEventListener('pointercancel', endLook);
    }
  }

  bindActionButtons() {
    const bindPress = (id, actionName) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.add('pressed');
        triggerHaptic(12);
        this.actions.trigger(actionName);
      });
      const release = () => el.classList.remove('pressed');
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
    };

    const bindHold = (id, propName) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.add('pressed');
        this.actions[propName] = true;
        if (propName === 'jumpHeld') this.actions.trigger('jump');
      });
      const release = () => {
        el.classList.remove('pressed');
        this.actions[propName] = false;
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
    };

    bindPress('m-btn-gather', 'interact');
    bindPress('m-btn-use', 'use');
    bindPress('m-btn-veh', 'vehicle');
    bindHold('m-btn-jump', 'jumpHeld');
    bindPress('m-btn-horn', 'horn');

    const sprintBtn = document.getElementById('m-btn-sprint');
    if (sprintBtn) {
      sprintBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.actions.sprintToggled = !this.actions.sprintToggled;
        sprintBtn.classList.toggle('active', this.actions.sprintToggled);
        triggerHaptic(10);
      });
    }

    const quickBtn = document.getElementById('m-btn-quick');
    const quickDrawer = document.getElementById('touch-quick-drawer');
    if (quickBtn && quickDrawer) {
      quickBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        quickDrawer.hidden = !quickDrawer.hidden;
      });
    }
  }

  bindLifecycle() {
    window.addEventListener('contextmenu', (e) => {
      if (e.target.closest('#game-canvas, #mobile-controls')) e.preventDefault();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.actions.clearAll();
        this.joy.active = false;
        this.look.active = false;
      }
    });
  }

  async requestWakeLock() {
    if (typeof navigator !== 'undefined' && 'wakeLock' in navigator && !this.wakeLock) {
      try {
        this.wakeLock = await navigator.wakeLock.request('screen');
      } catch {
        // ignore if denied or battery saver blocks it
      }
    }
  }

  updateContext(inVehicle, vehicleType) {
    const footCluster = document.getElementById('touch-foot-cluster');
    const vehCluster = document.getElementById('touch-veh-cluster');
    if (footCluster && vehCluster) {
      footCluster.hidden = Boolean(inVehicle);
      vehCluster.hidden = !inVehicle;
    }
    const hornBtn = document.getElementById('m-btn-horn');
    if (hornBtn) {
      hornBtn.textContent = vehicleType === 'boat' ? 'ANCHOR' : 'HORN';
    }
  }

  pollGamepad(enabled = true) {
    if (!enabled || !navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    const gp = pads?.[0];
    if (!gp) return null;

    const dead = (v) => (Math.abs(v) < 0.16 ? 0 : v);
    return {
      moveX: dead(gp.axes[0] || 0),
      moveY: dead(gp.axes[1] || 0),
      lookX: dead(gp.axes[2] || 0),
      lookY: dead(gp.axes[3] || 0),
      jump: gp.buttons[0]?.pressed,
      use: gp.buttons[1]?.pressed,
      interact: gp.buttons[2]?.pressed,
      vehicle: gp.buttons[3]?.pressed,
      sprint: gp.buttons[7]?.pressed || gp.buttons[10]?.pressed,
    };
  }
}
