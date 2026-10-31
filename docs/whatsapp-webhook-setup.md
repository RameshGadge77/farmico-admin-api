# FARMICO WhatsApp Cloud API Webhook Setup

## Architecture overview

FARMICO’s NestJS Meta module (`src/integrations/meta`) already provides:

- Provider abstraction (`MetaWhatsAppProvider`)
- `MockMetaWhatsAppProvider` (local/dev)
- `MetaCloudWhatsAppProvider` (Meta Graph / WhatsApp Cloud API)
- Conversation + message MongoDB persistence
- Admin APIs for connect/send/templates
- Public webhook verification + event ingestion

This guide covers **real Meta webhook** configuration on top of that architecture.

```
Meta Cloud API
  → GET/POST https://YOUR_API_DOMAIN/webhooks/whatsapp
      → MetaWebhookController
          → WhatsAppWebhookService
              → MetaWhatsAppProvider.processWebhookEvent / verifyWebhookSignature
              → WhatsApp conversations + messages (MongoDB)
```

Legacy alias (still supported): `https://YOUR_API_DOMAIN/webhooks/meta/whatsapp`

## Environment variables

```env
# Provider selection: mock | meta
WHATSAPP_PROVIDER=mock
# Legacy equivalent: META_MOCK_MODE=true|false

WHATSAPP_ACCESS_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_BUSINESS_ACCOUNT_ID=

WHATSAPP_WEBHOOK_VERIFY_TOKEN=
META_APP_SECRET=
META_APP_ID=

# Graph API version used by the Cloud provider (example)
WHATSAPP_API_VERSION=v21.0
# Legacy alias: META_GRAPH_API_VERSION=v21.0

# Enforce X-Hub-Signature-256 for real mode.
# Always enforced when NODE_ENV=production and provider is meta.
WHATSAPP_WEBHOOK_SIGNATURE_VALIDATION=true

# OAuth (existing)
META_REDIRECT_URI=https://YOUR_API_DOMAIN/integrations/meta/callback
META_TOKEN_ENCRYPTION_KEY=
```

Notes:

- Never commit real tokens/secrets.
- Mock mode works without Meta credentials.
- `WHATSAPP_*` keys alias the existing `META_*` keys where applicable.
- For real testing with a System User token, set `WHATSAPP_ACCESS_TOKEN` (+ phone/WABA IDs), switch `WHATSAPP_PROVIDER=meta`, then call:

```bash
curl -X POST "$API/integrations/whatsapp/connect" \
  -H "Authorization: Bearer $ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{"useEnvToken":true}'
```

That encrypts the env token into Mongo and syncs WABA/phone records from Graph (with env ID fallbacks).

## Local testing (mock)

1. Keep `WHATSAPP_PROVIDER=mock` (or `META_MOCK_MODE=true`).
2. Start the API (`pnpm start:dev`).
3. Connect mock WhatsApp:

```bash
curl -X POST "$API/integrations/whatsapp/connect" \
  -H "Authorization: Bearer $ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{"mockConnect":true}'
```

4. Simulate inbound / status events:

```bash
curl -X POST "$API/integrations/whatsapp/dev/simulate-webhook" \
  -H "Authorization: Bearer $ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{"from":"919876543210","text":"Hello from mock"}'
```

5. Or POST a Meta-shaped payload directly:

```bash
curl -X POST "$API/webhooks/whatsapp" \
  -H "Content-Type: application/json" \
  -d @sample-inbound.json
```

In mock mode, signature verification is skipped.

## Meta Developer Dashboard configuration

1. Open [Meta for Developers](https://developers.facebook.com/) → your app → **WhatsApp** → **Configuration**.
2. Set **Callback URL** to:

   `https://YOUR_API_DOMAIN/webhooks/whatsapp`

3. Set **Verify token** to the exact value of `WHATSAPP_WEBHOOK_VERIFY_TOKEN` (or `META_WEBHOOK_VERIFY_TOKEN`).
4. Click **Verify and save**. Meta sends:

   `GET /webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...`

   FARMICO returns the challenge as **plain text** on success, or HTTP 403 on failure.

5. Subscribe to the webhook field **`messages`** for the WhatsApp Business Account.
6. Associate the app with the correct WhatsApp Business Account / phone number.
7. Ensure the production API is publicly reachable over **HTTPS**.

## Sample payloads (sanitized)

### Inbound text

```json
{
  "object": "whatsapp_business_account",
  "entry": [
    {
      "id": "WABA_ID",
      "changes": [
        {
          "field": "messages",
          "value": {
            "messaging_product": "whatsapp",
            "metadata": {
              "display_phone_number": "15550001111",
              "phone_number_id": "PHONE_NUMBER_ID"
            },
            "contacts": [
              {
                "profile": { "name": "Sample Buyer" },
                "wa_id": "15551234567"
              }
            ],
            "messages": [
              {
                "from": "15551234567",
                "id": "wamid.SAMPLE_INBOUND_1",
                "timestamp": "1710000000",
                "type": "text",
                "text": { "body": "Interested in the lot" }
              }
            ]
          }
        }
      ]
    }
  ]
}
```

### Status update

```json
{
  "object": "whatsapp_business_account",
  "entry": [
    {
      "id": "WABA_ID",
      "changes": [
        {
          "field": "messages",
          "value": {
            "messaging_product": "whatsapp",
            "metadata": { "phone_number_id": "PHONE_NUMBER_ID" },
            "statuses": [
              {
                "id": "wamid.SAMPLE_OUTBOUND_1",
                "status": "delivered",
                "timestamp": "1710000001",
                "recipient_id": "15551234567"
              }
            ]
          }
        }
      ]
    }
  ]
}
```

## Security behaviour

- `X-Hub-Signature-256` is verified with HMAC-SHA256 over the **raw request body**.
- Comparison is timing-safe.
- Invalid signatures → HTTP 403.
- Production always enforces signatures for the real provider.
- Local/dev can set `WHATSAPP_WEBHOOK_SIGNATURE_VALIDATION=false` for real-provider debugging only.
- Access tokens / app secrets are never logged or returned by WhatsApp APIs.
- Inbound message idempotency uses unique `wamid`.
- Status updates ignore duplicates and out-of-order downgrades (e.g. READ → DELIVERED).

## Production checklist

1. Deploy API over HTTPS.
2. Set `WHATSAPP_PROVIDER=meta` (or `META_MOCK_MODE=false`).
3. Configure `META_APP_ID`, `META_APP_SECRET`, webhook verify token, encryption key.
4. Register callback URL + verify token in Meta dashboard.
5. Subscribe to `messages`.
6. Send a real WhatsApp message to the business number and confirm:
   - inbound row in `whatsapp_messages`
   - conversation metadata updated
7. Send an outbound message from FARMICO and confirm status webhooks update `sent` → `delivered` → `read` (or `failed`).

## Troubleshooting

| Symptom | Likely cause |
|---------|--------------|
| Meta verification fails | Verify token mismatch, or GET not returning plain-text challenge |
| POST rejected with 403 | Signature validation failed / missing `META_APP_SECRET` / raw body not preserved |
| Duplicate inbound ignored | Expected — same `wamid` already stored |
| Status not applied | Message not found, duplicate status, or out-of-order downgrade |
| Mock simulate endpoint blocked | Requires admin JWT, mock mode, and non-production `NODE_ENV` |

## Related docs

- `docs/META_WHATSAPP_INTEGRATION.md` — broader Meta connect/send/template overview

## Production readiness note

This integration is **not production-ready** until the webhook is deployed over HTTPS, verified by Meta, and tested with real inbound WhatsApp messages and status events.
