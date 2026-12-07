# Telegram Bot

This service uses [Telegraf](https://telegraf.js.org/) to show the welcome image and menu, and opens the deployed Sure Bingo Mini App from the **Play Bingo** button.

## Configure

Add these values to the project-root `.env` file. Do not commit the bot token.

```env
TELEGRAM_BOT_TOKEN=your-telegram-bot-token
MINI_APP_URL=https://your-mini-app.netlify.app
SUPPORT_USERNAME=your_support_username
TELEGRAM_BOT_MODE=polling
NODE_ENV=development
ENABLE_TEST_DEPOSITS=true
```

The welcome image is bundled at `services/telegram-bot/assets/sure-bingo-logo.png`.
For local development, set `NODE_ENV=development` and `ENABLE_TEST_DEPOSITS=true` to enable the bot's test-credit flow. Test credits are not payments and must remain disabled in production. The bot uses Telegram contact sharing to link a user's own phone number to their Telegram account.

## Render Webhook

The Render Blueprint runs this bot as a web service in webhook mode. It uses Render's `RENDER_EXTERNAL_URL` as the public HTTPS origin and `PORT` as the listener port. Set `TELEGRAM_WEBHOOK_SECRET` to a strong shared secret; the Blueprint generates one. The bot deterministically hashes generated values that contain characters Telegram does not allow in its webhook secret header. If the variable is missing, it derives a stable secret from `TELEGRAM_BOT_TOKEN`. Telegram requests are accepted only on the bot's webhook path and with its secret-token header. `GET /health` is used by Render's health check.

Do not run a polling copy of the same bot token alongside the webhook deployment. All replicas of this web service share the configured webhook URL and secret, so Telegram can deliver updates through Render without competing `getUpdates` pollers. The free Render plan may sleep while idle; use an always-on plan for production availability.

## Run with Docker Compose

The bot is part of the default Compose stack and starts after the player service is healthy. Configure `BOT_TOKEN`, `MINI_APP_URL`, and `INTERNAL_API_KEY` in the project-root `.env` first. Start the entire stack, including the bot, with:

```bash
docker compose up --build
```

Send `/start` to the bot to see the photo, greeting, and inline buttons. **Play Bingo** opens `MINI_APP_URL`. **Register** asks the user to share their own Telegram phone contact. In development, **Deposit** accepts a whole-number amount from 1 to 10,000 as a test-only credit; `/cancel` aborts the prompt. **Check Balance** reads the wallet balance from the player service.

Compose defaults `TELEGRAM_BOT_MODE` to `polling` for local development. Only run one local polling process per bot token. The phone registration and wallet lookup use the player service and the bot's internal API key. The Mini App displays the server balance and transaction history for Telegram-authenticated users. No real payment provider is connected; never present test credits as real deposits.
