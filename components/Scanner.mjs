import { Component, html } from '../../../packages/wire-node/src/index.mjs';
import { turnstilePath } from '../routes/TurnstilePaths.mjs';
import { requireTurnstileUser } from '../services/Operator.mjs';
import { scanPass } from '../services/ScanPass.mjs';
import { scanLog, scanOutcomes } from '../views/ScanLog.mjs';

export class Scanner extends Component {
  static models = { code: 'string' };
  static actions = ['scan'];
  state = { code: '' };
  #result = '';
  get pointId() { return this.context.params.id; }

  async scan() {
    const { code } = this.state;
    this.reset('code');
    this.#result = await scanPass(this.context, this.pointId, code);
  }

  render() {
    const { user } = requireTurnstileUser(this.context);
    const data = this.context.auth.gateTurnstile;
    const point = data.scanPoint(user.id, this.pointId);
    return html`<section class="admin-page"><header class="admin-heading"><div><p class="eyebrow">Gate Turnstile · Scanner</p><h1>${point.name}</h1>
      <p class="muted">Area: ${point.area}</p></div><a class="button subtle" href="${turnstilePath}" wire:navigate>Back to access points</a></header>
      ${!this.context.turnstileController || !point.deviceId ? html`<p class="notice danger">Opening is not configured for this point.</p>` : ''}
      <section class="admin-card"><h2>Scan a building pass</h2><p class="muted">Use a QR reader that types the code and sends Enter, or enter the code manually.</p>
        <form class="form-grid narrow" wire:submit="scan"><label class="field">Pass code<input wire:model="code" type="text" value="" required autofocus
          maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
          <div><button class="button primary" type="submit" wire:loading.attr="disabled">Scan pass</button></div></form>
        ${this.#result ? html`<p class="notice ${this.#result === 'accepted' ? 'success' : 'danger'}" role="status" wire:loading.remove
          data-turnstile-result="${this.#result}">${scanOutcomes[this.#result]}</p>` : ''}
      </section>${scanLog(data.scans.recent(point.id))}</section>`;
  }
}
