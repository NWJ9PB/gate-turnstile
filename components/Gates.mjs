import { Component, HttpError, html } from '../../../packages/wire-node/src/index.mjs';
import { gatePath, turnstilePath } from '../routes/TurnstilePaths.mjs';
import { requireGateOperator } from '../services/Operator.mjs';

const field = (label, key, value) => html`<label class="field"><span>${label}</span><input wire:model="${key}" value="${value}" maxlength="80" required></label>`;

export class Gates extends Component {
  static models = { name: 'string', area: 'string' };
  static actions = ['create'];
  state = { name: '', area: '' };

  create() {
    requireGateOperator(this.context);
    this.resetValidation();
    let id;
    try { id = this.context.auth.gateTurnstile.create(this.state); }
    catch (error) {
      if (!(error instanceof HttpError) || ![409, 422].includes(error.status)) throw error;
      return this.addError('gate', error.message);
    }
    this.reset('name', 'area');
    this.skipRender();
    this.redirect(gatePath(id), { navigate: true });
  }

  render() {
    const gates = this.context.auth.gateTurnstile.gates();
    return html`<section class="admin-page"><header class="admin-heading"><div><p class="eyebrow">Gate Turnstile</p>
      <h1>Access point setup</h1><p class="muted">Configure entrance and internal points, map devices, and assign building staff.</p></div>
      <a class="button subtle" href="${turnstilePath}" wire:navigate>Back to workspace</a></header>
      <section class="admin-card"><h2>Gates</h2>${gates.length ? html`
        <div class="table-scroll" tabindex="0" role="region" aria-label="Gates"><table class="admin-table"><thead><tr><th scope="col">Gate</th><th scope="col">Area</th></tr></thead>
          <tbody>${gates.map(gate => html`<tr wire:key="${gate.id}"><td><a class="table-link" href="${gatePath(gate.id)}" wire:navigate>${gate.name}</a></td><td>${gate.area}</td></tr>`)}</tbody></table></div>` :
        html`<p class="admin-empty">No gates yet.</p>`}</section>
      <section class="admin-card"><h2>Create a gate</h2>
        ${this.error('gate') ? html`<p class="notice danger" role="alert">${this.error('gate')}</p>` : ''}
        <form class="form-grid narrow" wire:submit="create">${field('Gate name', 'name', this.state.name)}${field('Area', 'area', this.state.area)}
          <div><button class="button primary" type="submit" wire:loading.attr="disabled">Create gate</button></div></form>
      </section></section>`;
  }
}
