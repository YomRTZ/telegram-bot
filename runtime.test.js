import test from "node:test";
import assert from "node:assert/strict";
import { createBotLaunchOptions, TELEGRAM_WEBHOOK_PATH } from "./runtime.js";

const webhookEnv = {
  TELEGRAM_BOT_MODE: "webhook",
  RENDER_EXTERNAL_URL: "https://sure-bingo-bot.onrender.com",
  TELEGRAM_WEBHOOK_SECRET: "a-secure-shared-secret_123",
  PORT: "10000",
};

test("uses polling when no webhook mode or Render URL is configured", () => {
  assert.equal(createBotLaunchOptions({}), undefined);
});

test("uses a secured webhook on Render's public URL and assigned port", () => {
  const options = createBotLaunchOptions(webhookEnv);
  assert.equal(options.webhook.domain, "sure-bingo-bot.onrender.com");
  assert.equal(options.webhook.path, TELEGRAM_WEBHOOK_PATH);
  assert.equal(options.webhook.port, 10000);
  assert.equal(options.webhook.secretToken, webhookEnv.TELEGRAM_WEBHOOK_SECRET);
  assert.ok(createBotLaunchOptions({
    RENDER_EXTERNAL_URL: webhookEnv.RENDER_EXTERNAL_URL,
    TELEGRAM_WEBHOOK_SECRET: webhookEnv.TELEGRAM_WEBHOOK_SECRET,
  }).webhook);
});

test("normalizes secrets with Telegram-disallowed characters deterministically", () => {
  const env = { ...webhookEnv, TELEGRAM_WEBHOOK_SECRET: "render-generated/secret+value=" };
  const firstToken = createBotLaunchOptions(env).webhook.secretToken;
  const secondToken = createBotLaunchOptions(env).webhook.secretToken;

  assert.match(firstToken, /^[a-f0-9]{64}$/);
  assert.equal(firstToken, secondToken);
});

test("derives a stable Telegram-safe webhook secret from the bot token when unset", () => {
  const env = {
    TELEGRAM_BOT_MODE: "webhook",
    RENDER_EXTERNAL_URL: webhookEnv.RENDER_EXTERNAL_URL,
    TELEGRAM_BOT_TOKEN: "123456:bot-token-secret",
  };
  const firstToken = createBotLaunchOptions(env).webhook.secretToken;
  const secondToken = createBotLaunchOptions(env).webhook.secretToken;

  assert.match(firstToken, /^[a-f0-9]{64}$/);
  assert.equal(firstToken, secondToken);
  assert.throws(
    () => createBotLaunchOptions({ ...env, TELEGRAM_BOT_TOKEN: undefined }),
    /TELEGRAM_BOT_TOKEN is required to derive the webhook secret/
  );
});

test("serves Render health checks without accepting non-webhook routes", () => {
  const { cb } = createBotLaunchOptions(webhookEnv).webhook;
  const healthResponse = {
    headers: {},
    writeHead(status, headers = {}) {
      this.status = status;
      this.headers = headers;
    },
    end(body) {
      this.body = body;
    },
  };
  cb({ method: "GET", url: "/health" }, healthResponse);
  assert.equal(healthResponse.status, 200);
  assert.deepEqual(JSON.parse(healthResponse.body), { status: "ok" });

  const notFoundResponse = {
    writeHead(status) {
      this.status = status;
    },
    end() {},
  };
  cb({ method: "GET", url: "/not-health" }, notFoundResponse);
  assert.equal(notFoundResponse.status, 404);
});

test("fails closed when webhook configuration is incomplete", () => {
  assert.throws(
    () => createBotLaunchOptions({ TELEGRAM_BOT_MODE: "webhook" }),
    /TELEGRAM_WEBHOOK_DOMAIN or RENDER_EXTERNAL_URL is required/
  );
  assert.throws(
    () => createBotLaunchOptions({ ...webhookEnv, TELEGRAM_WEBHOOK_SECRET: "x".repeat(4097) }),
    /TELEGRAM_WEBHOOK_SECRET must be no longer/
  );
  assert.throws(
    () => createBotLaunchOptions({ ...webhookEnv, PORT: "not-a-port" }),
    /PORT must be a valid TCP port/
  );
});
