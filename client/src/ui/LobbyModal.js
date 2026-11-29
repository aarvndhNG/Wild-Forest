import { SOCKET_EVENTS } from '../../../shared/protocol.js';

export class LobbyModal {
  constructor({ showToast, getRoomCode, getMode, getSelfId, getSocket, getSurvival, getPing }) {
    this.showToast = showToast;
    this.getRoomCode = getRoomCode;
    this.getMode = getMode;
    this.getSelfId = getSelfId;
    this.getSocket = getSocket;
    this.getSurvival = getSurvival;
    this.getPing = getPing;

    this.overlay = document.getElementById('players-overlay');
    this.listEl = document.getElementById('players-list');
    this.codeEl = document.getElementById('lobby-room-code');
    this.metaEl = document.getElementById('lobby-meta');
    this.hostControlsEl = document.getElementById('host-controls');
    this.chkHostPvp = document.getElementById('chk-host-pvp');
    this.playerCountEl = document.getElementById('hud-player-count');
    this.latestRoomState = null;

    document.getElementById('hud-room-pill')?.addEventListener('click', () => this.copyRoomCode());
    document.getElementById('btn-copy-code')?.addEventListener('click', () => this.copyRoomCode());
    document.getElementById('btn-share-code')?.addEventListener('click', () => this.shareRoomInvite());
    document.getElementById('btn-players-toggle')?.addEventListener('click', () => this.toggle(true));
    document.getElementById('m-q-players')?.addEventListener('click', () => this.toggle(true));
    document.getElementById('btn-players-close')?.addEventListener('click', () => this.toggle(false));
    this.chkHostPvp?.addEventListener('change', () => {
      this.getSocket()?.emit(SOCKET_EVENTS.UPDATE_ROOM_SETTINGS, { pvp: this.chkHostPvp.checked });
    });

    try {
      const urlRoom = new URLSearchParams(window.location.search).get('room');
      if (urlRoom) {
        const codeInput = document.getElementById('input-room-code');
        if (codeInput) codeInput.value = urlRoom.toUpperCase().slice(0, 5);
      }
    } catch {}
  }

  setRoomState(room) {
    this.latestRoomState = room;
    if (this.playerCountEl) this.playerCountEl.textContent = String(room?.players?.length || 1);
    if (this.overlay && !this.overlay.hidden) this.render();
  }

  copyRoomCode() {
    const code = this.getRoomCode() || 'LOCAL';
    if (code === 'LOCAL') {
      this.showToast('Offline Solo mode — create a room to invite friends');
      return;
    }
    navigator.clipboard?.writeText(code).then(
      () => this.showToast(`Copied room code ${code}!`),
      () => this.showToast(`Room code: ${code}`)
    );
  }

  shareRoomInvite() {
    const code = this.getRoomCode() || 'LOCAL';
    if (code === 'LOCAL') {
      this.showToast('Offline Solo mode — create a room first');
      return;
    }
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}`;
    if (navigator.share) {
      navigator.share({ title: 'Wild Forest', text: `Join my Wild Forest room (${code})!`, url }).catch(() => {});
    } else {
      navigator.clipboard?.writeText(url).then(
        () => this.showToast(`Copied invite link for ${code}!`),
        () => this.showToast(`Room ${code}: ${url}`)
      );
    }
  }

  render() {
    if (!this.overlay) return;
    const room = this.latestRoomState;
    const selfId = this.getSelfId();
    const code = room?.code || this.getRoomCode() || 'LOCAL';
    if (this.codeEl) this.codeEl.textContent = code;
    const isHost = Boolean(room && selfId && room.hostId === selfId);
    if (this.metaEl) {
      const modeName = room?.mode || this.getMode() || 'survival';
      const pvpTxt = room?.settings?.pvp ? 'PvP ON' : 'PvP OFF';
      this.metaEl.textContent = `Mode: ${modeName} · ${pvpTxt}`;
    }
    if (this.hostControlsEl) {
      this.hostControlsEl.hidden = !isHost;
      if (this.chkHostPvp && room) this.chkHostPvp.checked = Boolean(room.settings?.pvp);
    }
    if (!this.listEl) return;
    this.listEl.innerHTML = '';
    const survival = this.getSurvival();
    const list = room?.players || [{
      id: 'local',
      name: document.getElementById('input-name')?.value.trim() || 'Survivor',
      color: '#38bdf8',
      hp: survival?.hp ?? 100,
      alive: survival?.alive ?? true,
      pingMs: 0,
    }];
    for (const p of list) {
      const row = document.createElement('div');
      row.className = 'player-row';
      const badges = [];
      if (room && p.id === room.hostId) badges.push('<span class="player-badge">HOST</span>');
      if (p.id === selfId || p.id === 'local') badges.push('<span class="player-badge">YOU</span>');
      const hpText = p.alive ? `${Math.round(p.hp ?? 100)} HP` : 'DOWN';
      const pingText = room ? `${p.id === selfId ? this.getPing() : (p.pingMs || 0)} ms` : 'LOCAL';
      row.innerHTML = `
        <div class="player-row-left">
          <span class="player-dot" style="background:${p.color || '#38bdf8'}"></span>
          <strong>${p.name}</strong>
          ${badges.join('')}
        </div>
        <div class="player-row-right">
          <span class="muted" style="margin:0">${hpText}</span>
          <span>${pingText}</span>
        </div>`;
      if (isHost && p.id !== selfId) {
        const kickBtn = document.createElement('button');
        kickBtn.type = 'button';
        kickBtn.className = 'btn-mini';
        kickBtn.textContent = 'Kick';
        kickBtn.addEventListener('click', () => {
          this.getSocket()?.emit(SOCKET_EVENTS.KICK_PLAYER, { targetId: p.id });
        });
        row.querySelector('.player-row-right').appendChild(kickBtn);
      }
      this.listEl.appendChild(row);
    }
  }

  toggle(force) {
    if (!this.overlay) return;
    const next = typeof force === 'boolean' ? !force : !this.overlay.hidden;
    this.overlay.hidden = next;
    if (!next) {
      this.render();
      document.exitPointerLock?.();
    }
  }
}
