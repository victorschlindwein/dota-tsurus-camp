import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DRAFT_CHAT_MAX_LENGTH,
  DRAFT_CHAT_RATE_LIMIT_MS,
  draftChatMessageSchema,
  isRateLimitedByTimestamp,
  sanitizeChatContent,
} from "./draft-chat-utils.ts";

describe("draft-chat-utils", () => {
  it("sanitizes whitespace, control characters, and excessive newlines while preserving normal text", () => {
    assert.equal(sanitizeChatContent("  bora time!  "), "bora time!");
    assert.equal(
      sanitizeChatContent("linha 1\r\n\r\n\r\nlinha 2\t!"),
      "linha 1\nlinha 2 !",
    );
    assert.equal(
      sanitizeChatContent("ola\u0000\u0007\u001b mundo\u007f"),
      "ola mundo",
    );
    assert.equal(sanitizeChatContent("   \n\t\r\n  "), "");
    assert.equal(sanitizeChatContent("GG WP! 🚀🔥"), "GG WP! 🚀🔥");
  });

  it("validates chat message length (1..280 after sanitization)", () => {
    assert.equal(
      draftChatMessageSchema.safeParse({ content: "" }).success,
      false,
    );
    assert.equal(
      draftChatMessageSchema.safeParse({ content: "   \n\t  " }).success,
      false,
    );
    assert.equal(
      draftChatMessageSchema.safeParse({ content: "\u0000\u0001" }).success,
      false,
    );

    const minValid = draftChatMessageSchema.safeParse({ content: " a " });
    assert.equal(minValid.success, true);
    if (minValid.success) {
      assert.equal(minValid.data.content, "a");
    }

    const exactMax = "x".repeat(DRAFT_CHAT_MAX_LENGTH);
    const maxWithPadding = `  ${exactMax}  `;
    const maxValid = draftChatMessageSchema.safeParse({
      content: maxWithPadding,
    });
    assert.equal(maxValid.success, true);
    if (maxValid.success) {
      assert.equal(maxValid.data.content.length, DRAFT_CHAT_MAX_LENGTH);
    }

    const tooLong = "x".repeat(DRAFT_CHAT_MAX_LENGTH + 1);
    assert.equal(
      draftChatMessageSchema.safeParse({ content: tooLong }).success,
      false,
    );
  });

  it("evaluates per-user rate limit cooldown correctly", () => {
    assert.deepEqual(isRateLimitedByTimestamp(null, 10_000), {
      limited: false,
      retryAfterMs: 0,
    });

    assert.deepEqual(isRateLimitedByTimestamp(10_000, 10_000), {
      limited: true,
      retryAfterMs: DRAFT_CHAT_RATE_LIMIT_MS,
    });

    assert.deepEqual(isRateLimitedByTimestamp(10_000, 10_500), {
      limited: true,
      retryAfterMs: 1500,
    });

    assert.deepEqual(isRateLimitedByTimestamp(10_000, 11_999), {
      limited: true,
      retryAfterMs: 1,
    });

    assert.deepEqual(isRateLimitedByTimestamp(10_000, 12_000), {
      limited: false,
      retryAfterMs: 0,
    });

    assert.deepEqual(isRateLimitedByTimestamp(10_000, 15_000), {
      limited: false,
      retryAfterMs: 0,
    });

    assert.deepEqual(isRateLimitedByTimestamp(10_000, 11_000, 3000), {
      limited: true,
      retryAfterMs: 2000,
    });
  });
});
