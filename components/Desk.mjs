import bwipjs from 'bwip-js/node';
import { Component, HttpError, html, raw } from '../../../packages/wire-node/src/index.mjs';
import { passKinds } from '../models/PassStore.mjs';
import { gatesPath, scannerPath } from '../routes/TurnstilePaths.mjs';
import { directories, directoryLabels } from '../services/AccessPolicy.mjs';
import { issuePass } from '../services/IssuePass.mjs';
import { requireTurnstileUser } from '../services/Operator.mjs';

const utc = time => new Date(time).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

export class Desk extends Component {
  static styles = ':scope [data-pass-code] { overflow-wrap: anywhere; }';
  static models = { name: 'string', kind: 'string', expires: 'string', pointIds: 'json', reusable: 'boolean', source: 'string', subjectId: 'string' };
  static actions = ['issue', 'revoke'];
  state = { name: '', kind: 'visitor', expires: '', pointIds: [], reusable: false, source: 'manual', subjectId: '', notice: '' };
  #issued = null;

  async issue() {
    this.resetValidation(); this.#issued = null; this.state.notice = '';
    try { this.#issued = await issuePass(this.context, this.state); }
    catch (error) {
      if (!(error instanceof HttpError) || error.status !== 422) throw error;
      this.addError('pass', error.message);
      return;
    }
    this.reset('name', 'subjectId');
  }

  revoke(id) {
    const { user } = requireTurnstileUser(this.context);
    this.context.auth.gateTurnstile.passes.revoke(user.id, id);
    this.#issued = null;
    this.state.notice = 'Pass revoked.';
  }

  issueForm(points, sources) {
    const { name, kind, expires, pointIds, reusable, source, subjectId } = this.state;
    return html`<section class="admin-card"><h2>Issue a pass</h2><p class="muted">A QR code can be used by whoever holds it. Share it privately.</p>
      <form class="form-grid" wire:submit="issue"><div class="admin-columns">
        <label class="field">Pass holder name<input wire:model="name" value="${name}" maxlength="80" required></label>
        <label class="field">Pass type<select wire:model="kind">${Object.entries(passKinds).map(([id, label]) => html`<option value="${id}"${kind === id ? html` selected` : ''}>${label}</option>`)}</select></label>
        <label class="field">Expires (UTC)<input type="datetime-local" wire:model="expires" value="${expires}" required></label>
        <label class="field">Identity source<select wire:model="source"><option value="manual">Manual (no directory account)</option>
          ${sources.map(id => html`<option value="${id}"${source === id ? html` selected` : ''}>${directoryLabels[id]}</option>`)}</select></label>
        ${sources.length ? html`<label class="field">Directory person ID (if selected)<input wire:model="subjectId" value="${subjectId}" maxlength="128" autocomplete="off" spellcheck="false"></label>` : ''}
      </div><fieldset><legend>Allowed access points</legend>${points.map(point => html`<div><label><input type="checkbox" wire:model="pointIds" value="${point.id}"${Array.isArray(pointIds) && pointIds.includes(point.id) ? html` checked` : ''}> ${point.name} · ${point.area}</label></div>`)}</fieldset>
      <div><label><input type="checkbox" wire:model="reusable"${reusable ? html` checked` : ''}> Reusable until expiry (Worker and Corporate only)</label></div>
      <div><button class="button primary" type="submit" wire:loading.attr="disabled">Issue QR pass</button></div></form></section>`;
  }

  render() {
    const { user, modules } = requireTurnstileUser(this.context);
    const data = this.context.auth.gateTurnstile;
    const points = data.pointsFor(user.id), issuePoints = points.filter(point => point.canIssue), passes = data.passes.list(user.id);
    const issued = this.#issued;
    return html`<section class="admin-page"><header class="admin-heading"><div><p class="eyebrow">Building access</p><h1>Gate Turnstile</h1>
      <p class="muted">Issue passes and operate the scanners for your assigned access points.</p></div>
      ${user.role === 'admin' ? html`<a class="button subtle" href="${gatesPath}" wire:navigate>Set up access points</a>` : ''}</header>
      ${this.error('pass') ? html`<p class="notice danger" role="alert">${this.error('pass')}</p>` : ''}
      ${this.state.notice ? html`<p class="notice success" role="status">${this.state.notice}</p>` : ''}
      ${issued ? html`<section class="admin-card" aria-label="Issued QR pass" wire:loading.remove><h2>Pass issued</h2><p>${passKinds[issued.kind]} · ${issued.name} · Expires ${utc(issued.expiresAt)}</p>
        <div role="img" aria-label="Pass QR code">${raw(bwipjs.toSVG({ bcid: 'qrcode', text: issued.code, scale: 5, padding: 14, backgroundcolor: 'FFFFFF' }))}</div>
        <p><code data-pass-code>${issued.code}</code></p><p class="muted">Save or share this QR now. The code will not be shown again.</p></section>` : ''}
      <section class="admin-card"><h2>Your access points</h2>${points.length ? html`<div class="table-scroll" role="region" aria-label="Your access points" tabindex="0"><table class="admin-table">
        <thead><tr><th scope="col">Access point</th><th scope="col">Access</th></tr></thead><tbody>${points.map(point => html`<tr><td><strong>${point.name}</strong><small>${point.area}</small></td>
        <td>${point.canIssue ? html`<span class="tag">Pass issuer</span>` : ''} ${point.canScan ? html`<a href="${scannerPath(point.id)}" aria-label="Open scanner for ${point.name}">Open scanner</a>` : ''}</td></tr>`)}</tbody></table></div>` :
        html`<p class="admin-empty">No access points assigned.</p>`}</section>
      ${issuePoints.length ? this.issueForm(issuePoints, Object.keys(directories(this.context, modules))) : ''}
      ${passes.length ? html`<section class="admin-card"><h2>My recent passes</h2><div class="table-scroll" role="region" aria-label="My recent passes" tabindex="0"><table class="admin-table">
        <thead><tr><th scope="col">Pass holder</th><th scope="col">Expires (UTC)</th><th scope="col">Access points</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
        <tbody>${passes.map(pass => html`<tr wire:key="${pass.id}"><td>${pass.name}<small>${passKinds[pass.kind]}${pass.reusable ? ' · Reusable' : ''}</small></td>
          <td>${utc(pass.expiresAt)}</td><td>${pass.points}</td><td>${pass.status}</td><td>${pass.status === 'Active' ? html`<button class="button subtle" type="button"
            wire:click="revoke('${pass.id}')" wire:confirm="Revoke this pass at every access point?" wire:loading.attr="disabled">Revoke</button>` : '—'}</td></tr>`)}</tbody>
      </table></div></section>` : ''}</section>`;
  }
}
