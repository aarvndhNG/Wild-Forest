/**
 * Handles mobile virtual joystick + action buttons and standard Gamepad API polling.
 */
export class GamepadAndTouch {
  constructor() {
    this.joy = { x: 0, y: 0, active: false, pointerId: null, originX: 0, originY: 0 };
    this.touchButtons = new Set();

    this.joyZone = document.getElementById('touch-joystick');
    this.joyKnob = document.getElementById('touch-knob');
    this.bindJoystick();
  }

  bindJoystick() {
    if (!this.joyZone || !this.joyKnob) return;
    const maxR = 42;

    this.joyZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.joy.active = true;
      this.joy.pointerId = e.pointerId;
      const rect = this.joyZone.getBoundingClientRect();
      this.joy.originX = rect.left + rect.width / 2;
      this.joy.originY = rect.top + rect.height / 2;
      this.joyZone.setPointerCapture?.(e.pointerId);
    });

    this.joyZone.addEventListener('pointermove', (e) => {
      if (!this.joy.active || e.pointerId !== this.joy.pointerId) return;
      const dx = e.clientX - this.joy.originX;
      const dy = e.clientY - this.joy.originY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(maxR, dist);
      const nx = dist > 0 ? (dx / dist) * clamped : 0;
      const ny = dist > 0 ? (dy / dist) * clamped : 0;
      this.joy.x = nx / maxR;
      this.joy.y = ny / maxR;
      this.joyKnob.style.transform = `translate(${nx}px, ${ny}px)`;
    });

    const resetJoy = () => {
      this.joy.active = false;
      this.joy.pointerId = null;
      this.joy.x = 0;
      this.joy.y = 0;
      this.joyKnob.style.transform = 'translate(0px, 0px)';
    };
    this.joyZone.addEventListener('pointerup', resetJoy);
    this.joyZone.addEventListener('pointercancel', resetJoy);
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
