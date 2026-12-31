# CITYMarket Prompt 2 and Prompt 4 secret configuration

This guide is for the deployment owner. The application intentionally fails closed when either key is missing or malformed. Do not commit key values, paste them into issues, or send them in chat.

## Required server-only environment variables

| Variable | Purpose | Format |
|---|---|---|
| `CITYMARKET_DELIVERY_NIN_KEY` | AES-256-GCM encryption of delivery-agent NIN values | Base64 encoding of exactly 32 random bytes |
| `CITYMARKET_DELIVERY_PIN_KEY` | HMAC-SHA256 PIN hashing and AES-256-GCM PIN encryption | Base64 encoding of exactly 32 random bytes |

Both variables are server-side secrets. Do not prefix them with `NEXT_PUBLIC_`.

## Generate keys locally on Windows PowerShell 7

Run this command twice, once for each variable. Keep each output private and store it in a password manager:

```powershell
$keyBytes = [System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
[Convert]::ToBase64String($keyBytes)
```

The output should be 44 Base64 characters (including any trailing `=`). Generate two different values. Never reuse one key for both purposes.

## Configure the keys

1. Open the CITYMarket project in the deployment provider's project settings.
2. Add both variables under the server-side Environment Variables section.
3. Apply them only to the intended environments. Start with a non-production test/preview environment.
4. Add the same values to local `.env.local` only if testing locally. Do not commit that file.
5. Redeploy the non-production environment and verify that delivery-agent registration and buyer PIN issue/retrieval/verification work.
6. Only after the tests pass, arrange a separately approved production change window. Do not apply database migrations or deploy production as part of this setup guide.

## Important key-management warnings

- Losing or replacing the NIN key makes existing encrypted NIN values unreadable unless the old key is securely retained and a planned re-encryption process is completed.
- Replacing the PIN key invalidates PINs issued with the old key. Allow outstanding PINs to expire or arrange a controlled reset before rotation.
- Do not put either key in GitHub source files, client-side variables, screenshots, logs, or support messages.
- Do not use a sample or publicly shared key in any environment.
- Never use real NINs or real delivery orders in disposable CI tests.

## Current validation boundary

The GitHub SQL security tests run against an isolated disposable database. They do not need these application secrets because they test database controls with synthetic values. Runtime delivery-agent registration and the end-to-end buyer PIN journey remain blocked until the two keys are configured in a safe test environment.

No production secret, production database, or production deployment is changed by this guide.
