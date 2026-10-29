# Surepass KYC/KYB integration

The mobile application never calls Surepass directly. `VerificationService` proxies all checks through the API so the Surepass JWT is not exposed in an app build.

Set these server environment values:

```env
SUREPASS_BASE_URL=https://sandbox.surepass.app
SUREPASS_JWT_TOKEN=your-sandbox-jwt
```

Use `https://kyc-api.surepass.app` and a production JWT when promoting to production. Do not place either token in Expo configuration or client-side source.

## Implemented routes

- `GET /verification/business/me` — checklist/status safe for the authenticated user.
- `POST /verification/business/profile` — business role, categories, markets, trade intent/scope, consent, and conditional declarations.
- `POST /verification/business/document` — PAN, GSTIN, CIN/LLPIN, FSSAI, IEC, or bank account/IFSC verification.
- `POST /verification/business/udyam/send-otp` and `POST /verification/business/udyam/submit-otp` — optional Udyam verification.

The provider endpoints used are PAN Comprehensive, GSTIN, Company Details, FSSAI, IEC Details, Bank Verification, and the Udyam OTP flow. Provider payloads are stored only in `BusinessVerification`; the mobile response is redacted (bank accounts are masked).

## Requirement policy

PAN, profile/business details, address, WhatsApp consent, business role, categories, markets, trade intent and trade scope are required.

GSTIN, FSSAI and bank checks become required only when the user declares them applicable. CIN/LLPIN is required for company/LLP entity types, and IEC is required for import/export scope. Udyam is always optional. Trading, APMC and broker licences require supporting document links when declared applicable.

Once the profile is saved, the account enters `pending` review. The admin queue displays the business declaration plus raw Surepass evidence. Approving a user approves their submitted business verification records; rejecting a user records the reason on both the user and verification records.

The order and listing controllers invoke `UsersService.assertUserCanTrade`, so all live buy/sell requests are refused until core profile, KYB, active role, and admin approval are complete.
