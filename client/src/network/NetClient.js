import { FIXED_DT, stepPlayerPhysics } from '../../../shared/physics.js';

/**
 * Timestamped snapshot interpolation buffer (~100ms render delay, capped extrapolation).
 */
export class SnapshotBuffer {
  constructor(interpDelayMs = 100, maxExtrapMs = 150) {
    this.interpDelayMs = interpDelayMs;
    this.maxExtrapMs = maxExtrapMs;
    this.entities = new Map(); // id -> Array<{ t, state }>
  }

  push(id, t, state) {
    let buf = this.entities.get(id);
    if (!buf) {
      buf = [];
      this.entities.set(id, buf);
    }
    buf.push({ t, state });
    if (buf.length > 20) buf.shift();
  }

  sample(id, nowServerEstMs) {
    const buf = this.entities.get(id);
    if (!buf || buf.length === 0) return null;

    const renderTime = nowServerEstMs - this.interpDelayMs;
    if (renderTime <= buf[0].t) return buf[0].state;

    for (let i = 0; i < buf.length - 1; i++) {
      const a = buf[i];
      const b = buf[i + 1];
      if (renderTime >= a.t && renderTime <= b.t) {
        const span = Math.max(1, b.t - a.t);
        const alpha = (renderTime - a.t) / span;
        return lerpEntityState(a.state, b.state, alpha);
      }
    }

    // Capped linear extrapolation from last two snapshots
    const last = buf[buf.length - 1];
    if (buf.length >= 2) {
      const prev = buf[buf.length - 2];
      const dtSnap = Math.max(1, last.t - prev.t);
      const extrapMs = Math.min(this.maxExtrapMs, renderTime - last.t);
      if (extrapMs > 0) {
        const ratio = extrapMs / dtSnap;
        return {
          ...last.state,
          x: last.state.x + (last.state.x - prev.state.x) * ratio,
          y: last.state.y + (last.state.y - prev.state.y) * ratio,
          z: last.state.z + (last.state.z - prev.state.z) * ratio,
        };
      }
    }
    return last.state;
  }
}

function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function lerpEntityState(a, b, t) {
  return {
    ...b,
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    rotY: lerpAngle(a.rotY || 0, b.rotY || 0, t),
    pitch: (a.pitch || 0) + ((b.pitch || 0) - (a.pitch || 0)) * t,
    roll: (a.roll || 0) + ((b.roll || 0) - (a.roll || 0)) * t,
  };
}

/**
 * Client-side prediction, reconciliation, and network simulator (latency, jitter, packet loss).
 */
export class NetPredictor {
  constructor() {
    this.nextSeq = 1;
    this.pendingInputs = [];
    this.lastAckError = 0;
    this.sim = { latencyMs: 0, jitterMs: 0, lossPct: 0 };
  }

  setSimulator({ latencyMs = 0, jitterMs = 0, lossPct = 0 } = {}) {
    this.sim.latencyMs = Math.max(0, Number(latencyMs) || 0);
    this.sim.jitterMs = Math.max(0, Number(jitterMs) || 0);
    this.sim.lossPct = Math.max(0, Math.min(90, Number(lossPct) || 0));
  }

  sendWithSim(emitFn) {
    if (this.sim.lossPct > 0 && Math.random() * 100 < this.sim.lossPct) {
      return; // simulated packet drop
    }
    const delay = this.sim.latencyMs + (this.sim.jitterMs > 0 ? (Math.random() - 0.5) * 2 * this.sim.jitterMs : 0);
    if (delay > 1) {
      setTimeout(emitFn, Math.max(0, delay));
    } else {
      emitFn();
    }
  }

  recordInput(input) {
    const cmd = { seq: this.nextSeq++, ...input };
    this.pendingInputs.push(cmd);
    if (this.pendingInputs.length > 120) this.pendingInputs.shift();
    return cmd;
  }

  reconcile(serverPlayer, localPhys, worldSim) {
    const ackSeq = serverPlayer.ackSeq || 0;
    this.pendingInputs = this.pendingInputs.filter((c) => c.seq > ackSeq);

    // Recompute authoritative state + replay unacked inputs
    const replay = {
      ...localPhys,
      x: serverPlayer.x,
      y: serverPlayer.y,
      z: serverPlayer.z,
      vx: serverPlayer.vx || 0,
      vy: serverPlayer.vy || 0,
      vz: serverPlayer.vz || 0,
    };

    for (const cmd of this.pendingInputs) {
      stepPlayerPhysics(replay, cmd, worldSim, FIXED_DT);
    }

    const err = Math.hypot(replay.x - localPhys.x, replay.y - localPhys.y, replay.z - localPhys.z);
    this.lastAckError = err;

    if (err > 2.2) {
      // Big desync: snap
      localPhys.x = replay.x;
      localPhys.y = replay.y;
      localPhys.z = replay.z;
      localPhys.vx = replay.vx;
      localPhys.vy = replay.vy;
      localPhys.vz = replay.vz;
    } else if (err > 0.12) {
      // Small error: smooth blend
      localPhys.x += (replay.x - localPhys.x) * 0.35;
      localPhys.y += (replay.y - localPhys.y) * 0.35;
      localPhys.z += (replay.z - localPhys.z) * 0.35;
      localPhys.vx = replay.vx;
      localPhys.vy = replay.vy;
      localPhys.vz = replay.vz;
    }
    return err;
  }
}
