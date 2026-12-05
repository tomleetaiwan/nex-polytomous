import assert from "node:assert/strict";
import { test } from "node:test";
import { detectLocale } from "../src/i18n.ts";

test("locale follows first supported browser preference and matches viewer Chinese behavior", () => {
  assert.equal(detectLocale(["fr-FR", "zh-CN", "en-US"]), "zh-Hant");
  assert.equal(detectLocale(["en-GB", "zh-TW"]), "en");
  assert.equal(detectLocale([], "zh-TW"), "zh-Hant");
  assert.equal(detectLocale(["fr"], "zh-TW"), "en");
});
