import { Component, HttpError, html } from '../../../packages/wire-node/src/index.mjs';
import { gatesPath, turnstilePath } from '../routes/TurnstilePaths.mjs';
import { gateRecord } from '../services/AccessPolicy.mjs';
import { requireGateOperator } from '../services/Operator.mjs';
import { scanLog } from '../views/ScanLog.mjs';

export class PointSettings extends Component {
  static models = { deviceId: 'string', email: 'string', permission: 'string' };
  static actions = ['saveDevice', 'assignStaff', 'revokeStaff'];
  state = { deviceId: '', email: '', permission: 'scanner', notice: '' };
  get pointId() { return this.context.params.id; }
  get data() { return this.context.auth.gateTurnstile; }

  mount() { this.state.deviceId = gateRecord(this.data, this.pointId).deviceId ?? ''; }

  change(work, notice) {
    requireGateOperator(this.context);
    gateRecord(this.data, this.pointId);
    this.state.notice = '';
    this.resetValidation();
    try { work(); this.state.notice = notice; }
    catch (error) {
      if (!(error instanceof HttpError) || ![409, 422].includes(error.status)) throw error;
      this.addError('point', error.message);
    }
  }

  saveDevice() { this.change(() => this.data.setDevice(this.pointId, this.state.deviceId), 'Device mapping saved.'); }
  assignStaff() {
    this.change(() => {
      this.data.assignStaff(this.pointId, this.state.email, this.state.permission);
      this.reset('email');
    }, 'Access assigned.');
  }
  revokeStaff(id, permission) { this.change(() => this.data.revokeStaff(this.pointId, id, permission), 'Access removed.'); }

  render() {
    const point = gateRecord(this.data, this.pointId);
    const staff = this.data.staff(point.id);
    return html`<section class="admin-page"><header class="admin-heading"><div><p class="eyebrow">Gate Turnstile · Setup</p>
      <h1>${point.name}</h1><p class="muted">Area: ${point.area}</p></div><a class="button subtle" wire:navigate href="${gatesPath}">All access points</a></header>
      ${this.error('point') ? html`<p class="notice danger" role="alert">${this.error('point')}</p>` : ''}
      ${this.state.notice ? html`<p class="notice success" role="status">${this.state.notice}</p>` : ''}
      <div class="admin-columns"><section class="admin-card"><h2>Controller mapping</h2><p class="muted">Use the device ID assigned to this point by the controller. Clear the mapping to pause opening.</p>
        <form class="form-grid" wire:submit="saveDevice"><label class="field">Device ID<input wire:model="deviceId" value="${this.state.deviceId}" maxlength="128" autocomplete="off"></label>
          <div><button type="submit" class="button subtle" wire:loading.attr="disabled">Save mapping</button></div></form></section>
      <section class="admin-card"><h2>Assign staff</h2><p class="muted">Issuers create passes for this point. Scanner operators can scan and see this point’s activity. No administrator role is needed.</p>
        <form class="form-grid" wire:submit="assignStaff"><label class="field">Verified account email<input type="email" wire:model="email" value="${this.state.email}" maxlength="254" required></label>
          <label class="field">Permission<select wire:model="permission"><option value="scanner"${this.state.permission === 'scanner' ? html` selected` : ''}>Scanner operator</option>
          <option value="issuer"${this.state.permission === 'issuer' ? html` selected` : ''}>Pass issuer</option></select></label>
          <div><button type="submit" class="button primary" wire:loading.attr="disabled">Assign access</button></div></form></section></div>
      <section class="admin-card"><h2>Point staff</h2>${staff.length ? html`<div class="table-scroll" role="region" aria-label="Point staff" tabindex="0"><table class="admin-table">
        <thead><tr><th scope="col">Account</th><th scope="col">Permission</th><th scope="col">Action</th></tr></thead>
        <tbody>${staff.map(row => html`<tr wire:key="${row.id}-${row.permission}"><td>${row.name}<small>${row.email}</small></td>
          <td>${row.permission === 'issuer' ? 'Pass issuer' : 'Scanner operator'}</td><td><button type="button" class="button subtle" wire:click="revokeStaff('${row.id}', '${row.permission}')" wire:loading.attr="disabled"
          aria-label="Remove ${row.permission} access for ${row.name}">Remove</button></td></tr>`)}</tbody></table></div>` : html`<p class="admin-empty">No staff assigned.</p>`}</section>
      ${scanLog(this.data.scans.recent(point.id))}
      <p><a href="${turnstilePath}" wire:navigate>Open Gate Turnstile workspace</a></p></section>`;
  }
}
