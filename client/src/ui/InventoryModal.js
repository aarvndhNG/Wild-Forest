import { SURVIVAL_ITEMS } from '../survival/SurvivalSystem.js';
import { SOCKET_EVENTS } from '../../../shared/protocol.js';

export class InventoryModal {
  constructor({ getSurvival, getSocket, renderHotbar, showToast, playClick }) {
    this.getSurvival = getSurvival;
    this.getSocket = getSocket;
    this.renderHotbar = renderHotbar;
    this.showToast = showToast;
    this.playClick = playClick;

    this.overlay = document.getElementById('inventory-overlay');
    this.gridEl = document.getElementById('inv-grid');
    this.tooltipEl = document.getElementById('inv-tooltip');
    this.chestPanel = document.getElementById('chest-panel');
    this.chestGridEl = document.getElementById('chest-grid');
    this.activeChest = null;

    document.getElementById('btn-inv-close')?.addEventListener('click', () => this.close());
    document.getElementById('btn-inv-toggle')?.addEventListener('click', () => this.toggle());
    document.getElementById('m-q-inv')?.addEventListener('click', () => this.toggle());
  }

  open(chest = null) {
    this.activeChest = chest;
    if (!this.overlay) return;
    this.overlay.hidden = false;
    this.render();
    document.exitPointerLock?.();
  }

  close() {
    if (!this.overlay) return;
    this.overlay.hidden = true;
    this.activeChest = null;
  }

  toggle() {
    if (!this.overlay) return;
    if (this.overlay.hidden) this.open(null);
    else this.close();
  }

  syncChest(structureId, items) {
    if (this.activeChest && this.activeChest.id === structureId) {
      this.activeChest.items = items || {};
      if (this.overlay && !this.overlay.hidden) this.render();
    }
  }

  render() {
    const survival = this.getSurvival();
    if (!survival || !this.gridEl) return;

    this.gridEl.innerHTML = '';
    for (const item of Object.values(SURVIVAL_ITEMS)) {
      const qty = survival.inventory[item.id] || 0;
      const cell = document.createElement('div');
      cell.className = `inv-slot${qty <= 0 ? ' inv-empty' : ''}`;
      cell.draggable = qty > 0;
      cell.title = `${item.name} (${qty})`;
      cell.innerHTML = `<span class="inv-ico">${item.icon}</span><span class="inv-name">${item.name}</span><span class="slot-qty">${qty}</span>`;

      cell.addEventListener('mouseenter', () => {
        if (this.tooltipEl) this.tooltipEl.textContent = `${item.icon} ${item.name} — Qty: ${qty}${item.placeable ? ' (Placeable)' : ''}. Drag onto hotbar to assign.`;
      });
      cell.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('text/plain', item.id);
      });
      cell.addEventListener('click', () => {
        this.playClick?.();
        if (this.activeChest && qty > 0) {
          this._transferToChest(item.id, 1);
        } else {
          survival.hotbar[survival.selectedSlot] = item.id;
          this.renderHotbar();
          this.showToast(`Equipped ${item.name} to slot ${survival.selectedSlot + 1}`);
        }
      });
      this.gridEl.appendChild(cell);
    }

    if (this.chestPanel && this.chestGridEl) {
      this.chestPanel.hidden = !this.activeChest;
      if (this.activeChest) {
        this.chestGridEl.innerHTML = '';
        const items = this.activeChest.items || {};
        for (const item of Object.values(SURVIVAL_ITEMS)) {
          const qty = items[item.id] || 0;
          if (qty <= 0) continue;
          const cell = document.createElement('button');
          cell.type = 'button';
          cell.className = 'inv-slot';
          cell.innerHTML = `<span class="inv-ico">${item.icon}</span><span class="inv-name">${item.name}</span><span class="slot-qty">${qty}</span>`;
          cell.addEventListener('click', () => {
            this.playClick?.();
            this._transferFromChest(item.id);
          });
          this.chestGridEl.appendChild(cell);
        }
        if (this.chestGridEl.children.length === 0) {
          this.chestGridEl.innerHTML = '<span class="muted">Chest is empty — click a bag item to store 1.</span>';
        }
      }
    }
  }

  _transferToChest(itemId, delta) {
    const survival = this.getSurvival();
    if (!survival || !this.activeChest) return;
    if ((survival.inventory[itemId] || 0) < 1) return;
    survival.inventory[itemId] -= 1;
    const sock = this.getSocket();
    if (sock?.connected) {
      sock.emit(SOCKET_EVENTS.CHEST_INTERACT, { structureId: this.activeChest.id, itemId, delta });
    } else {
      if (!this.activeChest.items) this.activeChest.items = {};
      this.activeChest.items[itemId] = (this.activeChest.items[itemId] || 0) + 1;
    }
    this.renderHotbar();
    this.render();
  }

  _transferFromChest(itemId) {
    const survival = this.getSurvival();
    if (!survival || !this.activeChest) return;
    const cur = this.activeChest.items?.[itemId] || 0;
    if (cur < 1) return;
    survival.addItem(itemId, 1);
    const sock = this.getSocket();
    if (sock?.connected) {
      sock.emit(SOCKET_EVENTS.CHEST_INTERACT, { structureId: this.activeChest.id, itemId, delta: -1 });
    } else {
      this.activeChest.items[itemId] = cur - 1;
    }
    this.renderHotbar();
    this.render();
  }
}
