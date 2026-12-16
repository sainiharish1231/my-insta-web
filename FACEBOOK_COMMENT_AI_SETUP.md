# Facebook Page comment AI replies

The Facebook Comment AI feature uses Meta Model API (Muse Spark) to draft a short public reply to new comments on selected Facebook Pages. It receives new comments through Page feed webhooks and skips comments where a reply is unavailable or the AI judges the comment sensitive or unclear. An optional configured private reply sends one Messenger message to that commenter.

## Server environment

Add these values to local `.env.local` and the deployed environment:

- `MODEL_API_KEY`: create a key in the [Meta Model API dashboard](https://dev.meta.ai/).
- `META_MODEL_NAME`: optional; defaults to `muse-spark-1.3`.
- `FACEBOOK_WEBHOOK_VERIFY_TOKEN`: a secret string you choose for webhook verification.
- Existing `FACEBOOK_APP_SECRET`, `MONGODB_URI`, and `SCHEDULED_POSTS_ENCRYPTION_KEY` are also required.

Never use a `NEXT_PUBLIC_` prefix for these secrets. Keep the encryption key stable.

## Meta Developer app setup

1. In Facebook Login, reconnect the Facebook/Instagram account after deploying this code. The OAuth request includes `pages_manage_engagement`, `pages_read_user_content`, and `pages_messaging` along with the existing Page permissions.
2. In App Dashboard → Webhooks, add the **Page** object and set callback URL to `https://YOUR_DOMAIN/api/instagram/webhook`. Enter the exact `FACEBOOK_WEBHOOK_VERIFY_TOKEN` value. Subscribe the app to the `feed` field.
3. In App Review, request Advanced Access for `pages_read_engagement`, `pages_manage_engagement`, and `pages_manage_metadata`. The connected person needs the Page's appropriate management/moderation task. Development mode only works for app-role users and test Pages.
4. Open Dashboard → **Facebook AI Replies**, select a linked Page, choose the reply style, optionally enter a private Messenger reply, and turn automatic replies on. Saving attempts to subscribe that Page to the `feed` webhook.
5. Add a real test comment to a selected Page post. Check Vercel function logs for `[facebook-comment-ai]` if it does not reply.

The webhook callback also handles the existing Instagram webhook. Configure the callback once and keep its verify token unchanged after Meta accepts it.

## Limits

Facebook video insights report aggregate view counts; they do not expose a list of ordinary video viewers that this app can invite. Page post reaction/comment APIs do not provide an official Graph API operation to batch-send follower invitations. Use Meta Business Suite's own invite controls when they are available on the Page.

Meta allows one private reply to a comment within seven days. Private messaging requires `pages_messaging` and a Page token whose user has the Page's messaging task; App Review/Advanced Access may be required outside app-role Pages.

Automatic public replies can be inappropriate even when AI-generated. The model is instructed to skip sensitive or unclear comments; review the Page's comments and pause automation if needed.
