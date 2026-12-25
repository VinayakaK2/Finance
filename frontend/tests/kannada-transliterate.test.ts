import { describe, expect, it } from "vitest";
import {
  KANNADA_DICTIONARY,
  containsKannada,
  getActiveAsciiWord,
  getKannadaSuggestions,
  normalizeNfc,
} from "@/lib/kannada-transliterate";

describe("kannada-transliterate (offline phonetic engine)", () => {
  it("contains a rich offline dictionary of 300+ Karnataka names & shop words", () => {
    expect(Object.keys(KANNADA_DICTIONARY).length).toBeGreaterThanOrEqual(300);
  });

  it("returns curated Kannada candidates first and literal English last", () => {
    const ramesh = getKannadaSuggestions("ramesh");
    expect(ramesh[0].value).toBe("ರಮೇಶ್");
    expect(ramesh[0].source).toBe("dictionary");
    expect(ramesh.at(-1)?.source).toBe("literal");
    expect(ramesh.at(-1)?.value).toBe("ramesh");

    expect(getKannadaSuggestions("mahesh")[0].value).toBe("ಮಹೇಶ್");
    expect(getKannadaSuggestions("suresh")[0].value).toBe("ಸುರೇಶ್");
    expect(getKannadaSuggestions("angadi")[0].value).toBe("ಅಂಗಡಿ");
    expect(getKannadaSuggestions("hotel")[0].value).toBe("ಹೋಟೆಲ್");
    expect(getKannadaSuggestions("gowda")[0].value).toBe("ಗೌಡ");
    expect(getKannadaSuggestions("lakshmi")[0].value).toBe("ಲಕ್ಷ್ಮೀ");
  });

  it("uses algorithmic phonetic fallback for unknown English spellings", () => {
    const res = getKannadaSuggestions("bandeppa");
    expect(res.length).toBeGreaterThanOrEqual(2);
    expect(containsKannada(res[0].value)).toBe(true);
    expect(res.at(-1)?.value).toBe("bandeppa");
  });

  it("extracts only the active ASCII word at caret without touching Kannada words", () => {
    const text = "ಅಂಗಡಿ ramesh 4";
    expect(getActiveAsciiWord(text, 12)).toEqual({
      word: "ramesh",
      start: 6,
      end: 12,
    });
    expect(getActiveAsciiWord(text, 3)).toBeNull();
    expect(getActiveAsciiWord(text, 14)).toBeNull();
  });

  it("normalizes NFC and collapses spaces cleanly", () => {
    expect(normalizeNfc("  ರಮೇಶ್   ಅಂಗಡಿ \t ")).toBe("ರಮೇಶ್ ಅಂಗಡಿ");
  });
});
