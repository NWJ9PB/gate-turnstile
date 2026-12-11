export const gatesPath = '/admin/gate-turnstile';
export const gatePath = id => `${gatesPath}/${id}`;
export const turnstilePath = '/gate-turnstile';
export const scannerPath = id => `${turnstilePath}/points/${id}/scanner`;
