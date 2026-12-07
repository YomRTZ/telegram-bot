import { createHash, createHmac } from "node:crypto";

export const TELEGRAM_WEBHOOK_PATH = "/telegram/webhook";

export function createBotLaunchOptions(env = process.env) {
  const mode = env.TELEGRAM_BOT_MODE || (env.RENDER_EXTERNAL_URL ? "webhook" : "polling");
  if (mode === "polling") return undefined;
  if (mode !== "webhook") {
    throw new Error('TELEGRAM_BOT_MODE must be either "polling" or "webhook".');
  }

  const publicUrl = env.TELEGRAM_WEBHOOK_DOMAIN || env.RENDER_EXTERNAL_URL;
  if (!publicUrl) {
    throw new Error("TELEGRAM_WEBHOOK_DOMAIN or RENDER_EXTERNAL_URL is required in webhook mode.");
  }

  let domain;
  try {
    const parsedUrl = new URL(publicUrl);
    if (parsedUrl.protocol !== "https:" || parsedUrl.pathname !== "/" ||
        parsedUrl.search || parsedUrl.hash) {
      throw new Error();
    }
    domain = parsedUrl.hostname;
  } catch {
    throw new Error("The Telegram webhook URL must be an HTTPS origin without a path.");
  }

  const configuredSecret = env.TELEGRAM_WEBHOOK_SECRET;
  let secretToken;
  if (typeof configuredSecret === "string" && configuredSecret.trim()) {
    if (configuredSecret.length > 4096) {
      throw new Error("TELEGRAM_WEBHOOK_SECRET must be no longer than 4096 characters.");
    }
    secretToken = /^[A-Za-z0-9_-]{1,256}$/.test(configuredSecret)
      ? configuredSecret
      : createHash("sha256").update(configuredSecret).digest("hex");
  } else {
    if (typeof env.TELEGRAM_BOT_TOKEN !== "string" || !env.TELEGRAM_BOT_TOKEN) {
      throw new Error("TELEGRAM_BOT_TOKEN is required to derive the webhook secret when TELEGRAM_WEBHOOK_SECRET is unset.");
    }
    secretToken = createHmac("sha256", env.TELEGRAM_BOT_TOKEN)
      .update("sure-bingo:telegram-webhook-secret:v1")
      .digest("hex");
  }

  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be a valid TCP port in webhook mode.");
  }

  return {
    webhook: {
      domain,
      path: TELEGRAM_WEBHOOK_PATH,
      port,
      host: "0.0.0.0",
      secretToken,
      cb(req, res) {
        if (req.method === "GET" && req.url === "/health") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ status: "ok" }));
          return;
        }
        res.writeHead(404);
        res.end();
      },
    },
  };
}
