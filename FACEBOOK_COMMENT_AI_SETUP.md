# Facebook Page comment AI replies

Facebook Page comment automation receives new comments through the Page `feed` webhook and sends the configured public reply followed by a private Messenger DM. Each comment can receive only one private reply, within Meta's allowed seven-day window.

## Server environment

Add these values to local `.env.local` and the deployed environment:

- `FACEBOOK_WEBHOOK_VERIFY_TOKEN`: a secret string you choose for webhook verification.
- Existing `FACEBOOK_APP_SECRET`, `MONGODB_URI`, and `SCHEDULED_POSTS_ENCRYPTION_KEY` are also required.

Never use a `NEXT_PUBLIC_` prefix for these secrets. Keep the encryption key stable.

## Meta Developer app setup

1. In Facebook Login, reconnect the Facebook/Instagram account after deploying this code. The OAuth request includes `pages_manage_engagement`, `pages_read_user_content`, and `pages_messaging` along with the existing Page permissions.
2. In App Dashboard → Webhooks, add the **Page** object and set callback URL to `https://YOUR_DOMAIN/api/instagram/webhook`. Enter the exact `FACEBOOK_WEBHOOK_VERIFY_TOKEN` value. Subscribe the app to the `feed` field.
3. In App Review, request Advanced Access for `pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement`, `pages_manage_metadata`, and `pages_messaging`. The connected person needs the Page's content and messaging tasks. Development mode only works for app-role users and test Pages.
4. Open Dashboard → **Facebook AI Replies**, select a linked Page, enter both the public reply and private Messenger DM, turn automatic replies on, and save. Saving attempts to subscribe that Page to the `feed` webhook.
5. Add a real test comment to a selected Page post. Check Vercel function logs for `[facebook-comment-ai]` if it does not reply.

The webhook callback also handles the existing Instagram webhook. Configure the callback once and keep its verify token unchanged after Meta accepts it.

## Limits

Facebook video insights report aggregate view counts; they do not expose a list of ordinary video viewers that this app can invite. Page post reaction/comment APIs do not provide an official Graph API operation to batch-send follower invitations. Use Meta Business Suite's own invite controls when they are available on the Page.

Meta allows one private reply to a comment within seven days. Private messaging requires `pages_messaging` and a Page token whose user has the Page's messaging task; App Review/Advanced Access may be required outside app-role Pages.

Review both messages before enabling automation; every new comment on the selected Page posts will receive them.
