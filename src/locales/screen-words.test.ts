import { describe, expect, it } from "vitest";

import { FINAL_ACTIONS, SECRET_FIELDS } from "../../server/saved-steps/screen-words";

// The words belong to the app being driven, not to the interface: a screen may be in any of these languages even
// though the interface speaks two. Adding one is a decision, so the list is fixed here.
const TARGET_LANGUAGES = [
  "de", "en", "es", "fa", "fr", "hi", "id", "it", "ja", "ko", "pl", "pt-br", "ru", "th", "tr", "uk", "vi", "zh", "zh-tw",
];

describe("the words saved steps look for on another app's screen", () => {
  it("cover every target language, so a language never lets a final action or a secret field through", () => {
    expect(Object.keys(FINAL_ACTIONS).sort()).toEqual(TARGET_LANGUAGES);
    expect(Object.keys(SECRET_FIELDS).sort()).toEqual(TARGET_LANGUAGES);
  });
});
