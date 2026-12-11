# Gate Turnstile

Open **Workspace → Gate Turnstile** (`/gate-turnstile`). Verified workspace members can issue passes and operate scanners if assigned to the corresponding access points. Visitors, workers, and corporate pass holders show their QR codes and do not need Baseplate accounts.

1. A workspace administrator opens **Set up access points** from Gate Turnstile. Create a point for each entrance, garage, lobby, or internal door that you want to control. Map it to the controller’s exact device ID. Then assign each verified staff account **Pass issuer**, **Scanner operator**, or both for that point. The administrator role does not automatically give either permission.
2. An issuer selects **Visitor**, **Worker**, or **Corporate**, the allowed points, and a UTC expiration (within 90 days). Save or share the QR privately when issued: whoever has the QR can present it, and the raw credential is not stored or shown again. The issuer can revoke it from **My recent passes**.
3. On each scanner station, sign in as an assigned operator and choose **Open scanner** for that point. Use a USB/Bluetooth QR reader in keyboard mode with an Enter suffix, or enter a code manually. A browser camera and unattended reader API are not included.

The server denies revoked, expired, unknown, and wrong-point passes. Removing the issuer’s authorization at a point also blocks that issuer’s passes there. Visitor passes are single-use per allowed point. Worker and corporate passes can opt into repeat use, with a 15-second per-point cooldown. A dispatched command consumes a single-use pass at that point even if confirmation is lost. The point scanner and its settings show the latest 50 audit entries; scan logs do not contain raw QR credentials.

## Connect an IoT controller

Set both variables on the Baseplate process and all workers, then restart. Until they are set and a point is mapped, a scan cannot send an open command. Clearing a point’s device mapping pauses new opening requests.

| Variable | Value |
| --- | --- |
| `GATE_TURNSTILE_CONTROLLER_URL` | Fixed HTTPS open-command endpoint. No credentials, query, or fragment. HTTP loopback is permitted only in development. |
| `GATE_TURNSTILE_CONTROLLER_TOKEN` | Bearer token restricted to sending open commands to the configured controller. Supply it through your deployment’s secret store. |

For an authorized scan, Baseplate records a pending command and sends a server-to-server `POST` with `Authorization: Bearer`, `Content-Type: application/json`, and `Idempotency-Key` equal to the audit command ID. The JSON body contains `deviceId` and `commandId`. The controller (or a vendor-specific adapter) must route by the exact device ID and deduplicate by command ID. Return HTTP 200 JSON with the same `commandId` and boolean `accepted`.

An acknowledgment is not proof that someone entered. A timeout, connection failure, or invalid reply is **unconfirmed**, never an approval. Baseplate does not automatically send another command; check the physical device before revoking and reissuing the pass for that point. Test the real controller and mappings before putting this on live doors. Do not use this as an emergency-egress control.

## Identity sources

- **Manual** is for a pass holder without a directory record, such as a visitor. No directory lookup is required.
- **Workspace accounts** is optional and appears if the Authentication module is enabled. Use the account ID from the end of its **Administration → Users** detail URL. The account must be active, verified, and not awaiting invitation acceptance.
- **External directory** works without the Authentication integration. If an issuer binds a pass to a directory, the server rechecks eligibility when issuing and before dispatching an open command. An unavailable directory or inactive identity denies entry; the server never falls back to another source.

## Connect an external directory

Expose a read-only lookup from the other application or from a small service in front of its database. Set these environment variables on the Baseplate process and every worker, then restart:

| Variable | Value |
| --- | --- |
| `GATE_TURNSTILE_DIRECTORY_URL` | Fixed HTTPS lookup URL, such as `https://directory.example.test/people/lookup`. No credentials, query, or fragment. Loopback HTTP is accepted only in development. |
| `GATE_TURNSTILE_DIRECTORY_TOKEN` | Read-only bearer token for that lookup. Supply it through your deployment's secret store. |

Leave both variables unset if you aren't using an external directory. Baseplate makes a server-to-server `GET` to the lookup URL with `id` as a query parameter and sends the token in the `Authorization: Bearer` header. For an existing person return HTTP 200 with `Content-Type: application/json` and an exact, case-sensitive ID plus a boolean:

```json
{ "id": "Staff-042", "active": true }
```

Return `active: false` for inactive people and HTTP 404 for unknown IDs. IDs are case-sensitive, 1–128 characters, start with an ASCII letter or digit, and may also contain `.`, `_`, `:`, `@`, `+`, or `-`. Use IDs that are never reassigned. The lookup must return current records, not cached eligibility. Redirects, malformed replies, timeouts, and other HTTP statuses cannot grant entry. Changing the lookup URL requires reissuing passes bound to the old directory; token rotation alone does not.

Existing access points from the manual grant workflow are preserved. Its old grants are retained for reference but are not QR passes and cannot open a device.
