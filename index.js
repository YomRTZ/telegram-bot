import dns from "node:dns";
import { existsSync } from "node:fs";
import https from "node:https";
import path from "node:path";
import { Telegraf, Markup } from "telegraf";
import { createBotLaunchOptions } from "./runtime.js";

dns.setDefaultResultOrder("ipv4first");

const {
  TELEGRAM_BOT_TOKEN,
  MINI_APP_URL,
  SUPPORT_USERNAME,
  PLAYER_SERVICE_URL = "http://player-service:3001",
  INTERNAL_API_KEY,
} = process.env;

if (!TELEGRAM_BOT_TOKEN) {
  throw new Error("TELEGRAM_BOT_TOKEN is required to start the Telegram bot.");
}

if (!MINI_APP_URL) {
  throw new Error("MINI_APP_URL is required to start the Telegram bot.");
}

if (MINI_APP_URL.includes(",")) {
  throw new Error("MINI_APP_URL must be a single HTTPS URL, not a comma-separated list.");
}

if (!INTERNAL_API_KEY) {
  throw new Error("INTERNAL_API_KEY is required for Telegram bot account operations.");
}

const miniAppUrl = new URL(MINI_APP_URL);
if (miniAppUrl.protocol !== "https:") {
  throw new Error("MINI_APP_URL must use HTTPS for Telegram Mini Apps.");
}
const registrationProfileUrl = new URL("profile", miniAppUrl).toString();

const welcomeVideoPath = process.env.WELCOME_VIDEO_PATH
  || path.resolve(process.cwd(), "assets/Untitled video.mp4");

if (!existsSync(welcomeVideoPath)) {
  throw new Error(`Welcome video not found: ${welcomeVideoPath}`);
}

const telegramAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 10000,
  autoSelectFamily: true,
  autoSelectFamilyAttemptTimeout: 3000,
});

const bot = new Telegraf(TELEGRAM_BOT_TOKEN, {
  telegram: {
    agent: telegramAgent,
  },
});
const depositPrompts = new Map();
const MAX_TEST_DEPOSIT = 10000;
const DEPOSIT_PROMPT_TTL_MS = 10 * 60 * 1000;

function isPrivateChat(ctx) {
  return ctx.chat?.type === "private";
}

function testDepositsEnabled() {
  return process.env.ENABLE_TEST_DEPOSITS === "true";
}

async function playerServiceRequest(path, body) {
  const response = await fetch(`${PLAYER_SERVICE_URL.replace(/\/+$/, "")}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Internal-Api-Key": INTERNAL_API_KEY,
    },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.error || "The player service could not complete this request.");
  }
  return result;
}

bot.start(async (ctx) => {
  if (ctx.from?.id) depositPrompts.delete(ctx.from.id);
  const keyboard = Markup.inlineKeyboard([
    [Markup.button.webApp("🎮 Play Bingo", miniAppUrl.toString())],
    [
      Markup.button.callback("Register", "register"),
      Markup.button.callback("Deposit", "deposit"),
    ],
    [
      Markup.button.callback("Check Balance", "balance"),
      Markup.button.callback("Contact Support", "support"),
    ],
    [
      Markup.button.callback("Instructions", "instructions"),
      Markup.button.callback("Invite", "invite"),
    ],
  ]);

  await ctx.replyWithVideo(
    { source: welcomeVideoPath },
    {
      caption: "<b>Sure Bingo 🎱</b>\nWelcome to Sure Bingo! Choose an option below.",
      parse_mode: "HTML",
      ...keyboard,
    }
  );
});

bot.action("register", async (ctx) => {
  await ctx.answerCbQuery();
  if (!isPrivateChat(ctx)) {
    await ctx.reply("Please register in a private chat with this bot to keep your phone number private.");
    return;
  }
  await ctx.reply(
    "Tap the button below to share your own Telegram phone number and verify your account.\n\nYou can also open the app and use its in-app contact prompt.",
    Markup.keyboard([
      [Markup.button.contactRequest("📱 Share my phone number")],
    ]).oneTime().resize()
  );
  await ctx.reply(
    "Or open the app directly:",
    Markup.inlineKeyboard([
      [Markup.button.webApp("Open app to share contact", registrationProfileUrl)],
    ])
  );
});

bot.on("contact", async (ctx) => {
  if (!isPrivateChat(ctx)) {
    await ctx.reply("For your privacy, share your contact only in a private chat with this bot.");
    return;
  }

  const contact = ctx.message.contact;
  const contactUserId = contact.user_id == null ? null : String(contact.user_id);
  const senderId = ctx.from ? String(ctx.from.id) : null;
  if (!senderId || contactUserId !== senderId) {
    await ctx.reply(
      "Please use the button to share your own Telegram phone number. Another person's contact cannot be registered.",
      Markup.removeKeyboard()
    );
    return;
  }

  try {
    const result = await playerServiceRequest("/internal/players/register-contact", {
      telegramId: String(ctx.from.id),
      username: ctx.from.username || null,
      firstName: ctx.from.first_name || "Player",
      phoneNumber: contact.phone_number,
    });
    await ctx.reply(
      `✅ Verified! Your phone number ${result.phoneNumber} is now linked to your account.`,
      Markup.removeKeyboard()
    );
  } catch (error) {
    console.error("Telegram contact registration failed:", error.message);
    await ctx.reply(
      error.message,
      Markup.removeKeyboard()
    );
  }
});

bot.action("deposit", async (ctx) => {
  await ctx.answerCbQuery();
  if (!isPrivateChat(ctx)) {
    await ctx.reply("Please use deposit in a private chat with this bot.");
    return;
  }
  if (!testDepositsEnabled()) {
    await ctx.reply(
      "To deposit Birr via CBE or Dashen Bank, open your Profile in the app, choose a phone number or account, and submit your screenshot or payment number.",
      Markup.inlineKeyboard([
        [Markup.button.webApp("Open Profile to Deposit", registrationProfileUrl)],
      ])
    );
    return;
  }

  depositPrompts.set(ctx.from.id, Date.now() + DEPOSIT_PROMPT_TTL_MS);
  await ctx.reply(
    `Test mode only: enter a whole-number demo amount from 1 to ${MAX_TEST_DEPOSIT} Birr.\nThis does not move or represent real money. Register and verify your phone first. Send /cancel to stop.`
  );
});

bot.command("cancel", async (ctx) => {
  if (ctx.from?.id) depositPrompts.delete(ctx.from.id);
  await ctx.reply("Test deposit cancelled.");
});

bot.on("text", async (ctx) => {
  if (!isPrivateChat(ctx) || ctx.message.text.startsWith("/")) return;
  const expiresAt = depositPrompts.get(ctx.from.id);
  if (!expiresAt) return;
  if (Date.now() > expiresAt) {
    depositPrompts.delete(ctx.from.id);
    await ctx.reply("The test deposit request expired. Tap Deposit to start again.");
    return;
  }

  const amountText = ctx.message.text.trim();
  if (!/^\d{1,5}$/.test(amountText) ||
      Number(amountText) < 1 ||
      Number(amountText) > MAX_TEST_DEPOSIT) {
    await ctx.reply(`Enter a whole number from 1 to ${MAX_TEST_DEPOSIT}, or send /cancel.`);
    return;
  }

  depositPrompts.delete(ctx.from.id);
  try {
    const result = await playerServiceRequest("/internal/wallet/test-deposits", {
      telegramId: String(ctx.from.id),
      amount: Number(amountText),
      idempotencyKey: `test-deposit:${ctx.from.id}:${ctx.update.update_id}`,
    });
    await ctx.reply(
      `Test credit successful: ${Number(amountText).toLocaleString("en-US")} demo Birr added. Your demo balance is ${Number(result.balance).toLocaleString("en-US")} Birr. This is not a real deposit.\n\nTo play, tap “Play Bingo” above, choose a stake, then select an available cartela.`
    );
  } catch (error) {
    console.error("Test deposit request failed:", error.message);
    await ctx.reply(error.message);
  }
});

bot.action("balance", async (ctx) => {
  await ctx.answerCbQuery();
  if (!isPrivateChat(ctx)) {
    await ctx.reply("Please check your balance in a private chat with this bot.");
    return;
  }
  try {
    const result = await playerServiceRequest("/internal/players/balance", {
      telegramId: String(ctx.from.id),
    });
    await ctx.reply(
      `Balance: ${result.balance} Birr${result.phoneVerified ? "\nPhone: verified" : "\nPhone: not verified"}`
    );
  } catch (error) {
    await ctx.reply(error.message);
  }
});

bot.action("instructions", async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.reply(
    "How to play:\n1. Use Register to share and verify your own Telegram phone contact.\n2. In development only, use Deposit to add a clearly labeled test credit.\n3. Open Play Bingo, choose a game and stake, and follow the in-app prompts.\n\nTest credits are not real money. No real payment provider is connected."
  );
});

bot.action("support", async (ctx) => {
  await ctx.answerCbQuery();
  const username = SUPPORT_USERNAME?.trim().replace(/^@/, "");

  if (!username) {
    await ctx.reply("Support is not configured yet. Set SUPPORT_USERNAME in the project .env file.");
    return;
  }

  await ctx.reply(
    "Contact support:",
    Markup.inlineKeyboard([
      [Markup.button.url("Open support chat", `https://t.me/${username}`)],
    ])
  );
});

bot.action("invite", async (ctx) => {
  await ctx.answerCbQuery();
  const username = ctx.botInfo.username;
  await ctx.reply(
    `Invite a friend with this bot link:\nhttps://t.me/${username}\n\nReferral tracking is not connected yet.`
  );
});

bot.catch((error) => {
  console.error("Telegram bot update failed:", error);
});

let launchOptions;
try {
  launchOptions = createBotLaunchOptions();
} catch (error) {
  console.error("Telegram bot launch configuration failed:", error.message);
  process.exit(1);
}

bot.launch(launchOptions).catch((error) => {
  console.error("Telegram bot failed to start:", error);
  process.exitCode = 1;
});

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
