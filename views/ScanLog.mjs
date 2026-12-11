import { html } from '../../../packages/wire-node/src/index.mjs';
import { passKinds } from '../models/PassStore.mjs';

export const scanOutcomes = Object.freeze({
  accepted: 'Open command accepted', declined: 'Controller declined the command', unconfirmed: 'Opening could not be confirmed',
  pending: 'Waiting for controller confirmation', 'previous-unconfirmed': 'Previous opening is unconfirmed — check the device before reissuing',
  'point-unavailable': 'Opening is not configured for this point', 'invalid-pass': 'No issued pass matches this QR code',
  'wrong-point': 'This pass is not valid at this point', revoked: 'Pass revoked', expired: 'Pass expired',
  'issuer-unavailable': 'Issuer is no longer authorized at this point', 'already-used': 'This pass was already used at this point',
  'too-soon': 'Wait before scanning this pass again at this point', 'identity-inactive': 'Pass holder is not active in the selected directory',
  'identity-unavailable': 'The selected identity directory is unavailable',
});

export function scanLog(rows) {
  return html`<section class="admin-card"><h2>Recent scans at this point</h2><p class="muted">The latest 50 attempts. A controller acknowledgment is not proof of passage.</p>
    ${rows.length ? html`<div class="table-scroll" role="region" aria-label="Recent scans" tabindex="0"><table class="admin-table">
      <thead><tr><th scope="col">Time (UTC)</th><th scope="col">Outcome</th><th scope="col">Pass</th><th scope="col">Operator</th></tr></thead>
      <tbody>${rows.map(row => html`<tr wire:key="${row.id}" data-turnstile-outcome="${row.outcome}"><td>${new Date(row.scannedAt).toISOString().slice(0, 19).replace('T', ' ')}</td>
        <td>${scanOutcomes[row.outcome]}</td><td>${row.name ?? '—'}${row.kind ? html`<small>${passKinds[row.kind]}</small>` : ''}</td><td>${row.operator ?? '—'}</td></tr>`)}</tbody>
    </table></div>` : html`<p class="admin-empty">No scans recorded.</p>`}</section>`;
}
