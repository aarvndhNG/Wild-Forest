/**
 * Unified input-action layer written to by Keyboard, Touch, and Gamepad.
 * Replaces synthetic KeyboardEvent dispatching and supports edge-triggered presses.
 */
export class InputActions {
  constructor() {
    this.moveX = 0;
    this.moveY = 0;
    this.lookDX = 0;
    this.lookDY = 0;

    this.sprint = false;
    this.jumpHeld = false;
    this.boost = false;
    this.brake = false;
    this.throttle = 0;
    this.steer = 0;

    this.presses = new Set();
    this.sprintToggled = false;
  }

  trigger(action) {
    this.presses.add(action);
  }

  consume(action) {
    if (!this.presses.has(action)) return false;
    this.presses.delete(action);
    return true;
  }

  clearAll() {
    this.moveX = 0;
    this.moveY = 0;
    this.lookDX = 0;
    this.lookDY = 0;
    this.sprint = false;
    this.jumpHeld = false;
    this.boost = false;
    this.brake = false;
    this.throttle = 0;
    this.steer = 0;
    this.presses.clear();
  }
}

export function triggerHaptic(pattern = 15) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // ignore on unsupported browsers
    }
  }
}
