# Instagram keyword Auto DM setup

The app's Auto DM responds to an incoming Instagram message when its text matches an enabled keyword rule. Its Post/Reel comment automation can use an `Any text` rule to publicly reply and privately DM every new comment on supported feed posts and Reels. It ignores messages/comments sent by the business itself, records event IDs to avoid duplicate replies, and stores Page access tokens encrypted in MongoDB.

## Environment values

Set these on the server and in Vercel Production:

- `MONGODB_URI`
- `SCHEDULED_POSTS_ENCRYPTION_KEY` (the same stable 32-byte base64 key used by the Reel scheduler)
- `FACEBOOK_APP_SECRET` (Meta App Dashboard → App settings → Basic)
- `INSTAGRAM_WEBHOOK_VERIFY_TOKEN` (a long random string you create; enter the exact same value in Meta)
- `NEXT_PUBLIC_FACEBOOK_APP_ID` (already used by Instagram login)

Do not expose `FACEBOOK_APP_SECRET` or `SCHEDULED_POSTS_ENCRYPTION_KEY` with a `NEXT_PUBLIC_` prefix. Do not commit real secrets.

## Meta Developer setup

1. In Meta App Dashboard, add the Messenger product and enable Instagram Messaging for the app.
2. Configure Webhooks for the Instagram object. Use `https://YOUR_PUBLIC_DOMAIN/api/instagram/webhook` as the callback URL and the exact `INSTAGRAM_WEBHOOK_VERIFY_TOKEN` as the verify token. Subscribe to both `messages` and `comments` (and `messaging_postbacks` if using button replies later).
3. In Facebook Login permissions, request `instagram_manage_messages`, `pages_manage_metadata`, and `pages_messaging`, alongside the existing Instagram and Page permissions. The app requests these when connecting Instagram.
4. Reconnect the Instagram account after adding permissions. The callback saves the encrypted Page token and tries to subscribe the Page to messaging webhooks.
5. Publish the app and request App Review / Advanced Access for people outside the app's roles. Until approval, Meta may limit messages and webhook deliveries to app-role testers.
6. Open Dashboard → Instagram Automation and sync the account. For comments, select **Any Post/Reel comment**, leave Match as **Any text**, enter both the public reply and required private DM, and save the rule. Incoming DMs continue to use their separate keyword rules.

The Instagram account must be Professional and linked to the Facebook Page whose Page token has the `MESSAGING` task. Meta requires the Instagram `comments` webhook field, the relevant permissions, and the connected Page subscription for real-time comment events. Private comment replies are limited to one per comment within seven days. Meta message text has a 1,000-byte limit; the UI/API enforce that limit.

## Local development

Meta needs a publicly reachable HTTPS callback. `localhost` cannot receive live Instagram DM webhooks; deploy to a public Vercel URL or use a secure tunnel for development. Comment polling runs through the protected scheduler; keep its GitHub Actions schedule configured.
