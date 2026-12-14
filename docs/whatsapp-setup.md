# Weekly report on WhatsApp: one-time setup

The phone makes the PDF; a Supabase Edge Function (`supabase/functions/whatsapp`) relays it. You set this up once.
Never paste the token, app secret or verify token into chats or commit them: they go only into Supabase secrets.

## 1. Meta

1. developers.facebook.com → My Apps → Create app → "Other" → "Business". Add the **WhatsApp** product.
2. WhatsApp → API Setup: note the **Phone number ID** of the bot number (the free test number works for trying it out;
   it can only message numbers you add under "To" there, up to 5).
3. A token that doesn't expire: business.facebook.com → Settings → Users → System users → Add (admin) → Assign assets
   (your app, full control) → Generate token with `whatsapp_business_messaging` and `whatsapp_business_management`.
4. App settings → Basic: note the **App secret**.
5. Make up a **verify token** (any long random string).
6. For a real number for everyone: add it under WhatsApp → API Setup, verify the business, and set a display name.

## 2. Supabase

Run these yourself (in Claude Code, prefix with `!`), from the repo folder:

```
supabase login
supabase link --project-ref <project-ref>
supabase secrets set WHATSAPP_TOKEN=... WHATSAPP_PHONE_ID=... WHATSAPP_APP_SECRET=... WHATSAPP_VERIFY_TOKEN=...
supabase functions deploy whatsapp --no-verify-jwt
```

Then run the new part of `supabase/schema.sql` (the `reports` bucket, `report_recently`, the "upload a report" policy)
in the SQL editor.

## 3. Webhook

Meta app → WhatsApp → Configuration → Webhook:
- Callback URL: `https://<project-ref>.supabase.co/functions/v1/whatsapp`
- Verify token: the one you made up. Verify and save.
- Webhook fields: subscribe to **messages**.

## 4. The app

`mirror.config.json` → `"whatsappBot": "<bot number, digits with country code>"` (public). Rebuild the phone app.

## 5. Test

On the phone: Report tab → **Get my report on WhatsApp** → WhatsApp opens with "My Mirror report: XXXX-XXXX" → send.
The PDF arrives within a few seconds. Sending the same code again replies that it has expired.
If nothing comes back: Supabase → Edge Functions → whatsapp → Logs.
