# Meta WhatsApp Cloud API Integration (Farmico)

## 1. Architecture

```
Admin/API
  → MetaOAuthController / WhatsAppController / MetaWebhookController
    → MetaOAuthService / WhatsAppService / WhatsAppWebhookService / WhatsAppTemplateService
      → MetaWhatsAppProvider (interface)
        → MockMetaWhatsAppProvider     when META_MOCK_MODE=true
        → MetaCloudWhatsAppProvider   when META_MOCK_MODE=false
      → MongoDB (connections, WABA, phones, conversations, messages, templates)
```

Module path: `src/integrations/meta/`

- **Mock mode** = simulated Meta integration for development. It does **not** claim a real Meta connection.
- **Real mode** = WhatsApp Cloud API / Graph API calls.

Tokens are stored AES-256-GCM encrypted (`CredentialEncryptionService`) and are never returned by API responses.

## 2. Environment variables

```env
META_MOCK_MODE=true
META_APP_ID=
META_APP_SECRET=
META_REDIRECT_URI=http://localhost:3000/integrations/meta/callback
META_WEBHOOK_VERIFY_TOKEN=farmico-meta-webhook-verify
META_GRAPH_API_VERSION=v21.0
META_ACCESS_TOKEN=
META_TOKEN_ENCRYPTION_KEY=
```

- App starts with empty Meta credentials when `META_MOCK_MODE=true`.
- Encryption key falls back to `JWT_SECRET` if `META_TOKEN_ENCRYPTION_KEY` is empty.

## 3. Mock mode

With `META_MOCK_MODE=true`:

1. `POST /integrations/whatsapp/connect` `{ "mockConnect": true }` seeds mock Business + WABA + phone.
2. Sending messages returns fake `wamid.mock.*` IDs and persists messages.
3. `POST /integrations/whatsapp/dev/simulate-webhook` simulates inbound messages / status updates (admin auth, non-production only).
4. Webhook signature checks are skipped in mock mode; verify-token challenge still works.

## 4. Example: send a message (mock)

```bash
# 1) Login as admin → get JWT

# 2) Seed mock connection
curl -X POST "$API/integrations/whatsapp/connect" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"mockConnect":true}'

# 3) Status
curl -H "Authorization: Bearer $TOKEN" "$API/integrations/whatsapp/status"

# 4) Send text
curl -X POST "$API/integrations/whatsapp/messages" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"to":"919876543210","text":"Hello from Farmico"}'

# 5) Conversations
curl -H "Authorization: Bearer $TOKEN" "$API/integrations/whatsapp/conversations"
```

## 5. Simulate inbound webhook (mock)

```bash
curl -X POST "$API/integrations/whatsapp/dev/simulate-webhook" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"from":"919876543210","text":"Customer reply","customerName":"Ravi"}'

# Status update for an outbound wamid:
curl -X POST "$API/integrations/whatsapp/dev/simulate-webhook" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"statusWamid":"wamid.mock....","status":"delivered"}'
```

Public Meta webhook endpoints:

- `GET /webhooks/whatsapp` — verification challenge (plain text)
- `POST /webhooks/whatsapp` — events (`X-Hub-Signature-256` verified in real mode)
- Legacy aliases: `/webhooks/meta/whatsapp`

See `docs/whatsapp-webhook-setup.md` for Meta Dashboard configuration, sample payloads, and production checklist.

## 6. OAuth flow (real mode later)

1. `GET /integrations/meta/connect` → returns Meta authorization URL + state
2. User completes Meta login / business permission grant in browser
3. Meta redirects to `GET /integrations/meta/callback?code=...&state=...`
4. Backend exchanges code, stores encrypted token, syncs WABA + phones

In mock mode the connect URL is architectural only; use `mockConnect` to seed data without pretending OAuth succeeded.

## 7. Credentials required from the client later

When moving off mock mode, collect from the Meta Business Manager / App Dashboard:

| Item | Env / usage |
|------|-------------|
| Meta App ID | `META_APP_ID` |
| Meta App Secret | `META_APP_SECRET` |
| OAuth redirect URI (must match App settings) | `META_REDIRECT_URI` |
| Webhook verify token (you choose) | `META_WEBHOOK_VERIFY_TOKEN` |
| Graph API version | `META_GRAPH_API_VERSION` (e.g. `v21.0`) |
| Optional system user / long-lived token | `META_ACCESS_TOKEN` (future helpers) |
| Token encryption secret | `META_TOKEN_ENCRYPTION_KEY` |
| WhatsApp Business Account ID | synced after OAuth |
| WhatsApp phone number ID | synced after OAuth |
| Public HTTPS webhook URL | `https://<api-host>/webhooks/meta/whatsapp` |

**Never** collect or store Facebook/Instagram passwords.

## 8. Production security

- Keep `META_MOCK_MODE=false` in production.
- Dev simulate endpoints refuse to run when `NODE_ENV=production`.
- Do not log or return access tokens.
- Validate webhook signatures (`X-Hub-Signature-256`) in real mode.
- Restrict WhatsApp admin APIs with `JwtAuthGuard` + admin roles.
- Rotate Meta tokens / app secrets if leaked.

## 9. Still requires real Meta configuration

- Live OAuth against Facebook Login / Meta Business
- Sending to real WhatsApp users
- Template approval in Meta Business Manager
- Webhook delivery from Meta to your public URL
- Phone number quality / messaging limits
