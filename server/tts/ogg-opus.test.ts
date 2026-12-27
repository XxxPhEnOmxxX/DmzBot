import { describe, expect, it } from "vitest";
import { oggBytes } from "../testing/audio-fixtures.ts";
import { oggOpusSeconds } from "./ogg-opus.ts";

describe("an Ogg/Opus file's length", () => {
  it("comes from its last page, without the encoder's lead-in", () => {
    expect(oggOpusSeconds(oggBytes(2.5))).toBeCloseTo(2.5, 6);
  });

  it("is not read from another codec, a cut file or anything else", () => {
    const whole = oggBytes(2);
    expect(oggOpusSeconds(oggBytes(2, "vorbis"))).toBeUndefined();
    expect(oggOpusSeconds(whole.subarray(0, whole.length - 1))).toBeUndefined();
    expect(oggOpusSeconds(whole.subarray(0, 40))).toBeUndefined();
    expect(oggOpusSeconds(Buffer.concat([whole, Buffer.from("#EXTM3U\n/etc/passwd\n")]))).toBeUndefined();
    expect(oggOpusSeconds(Buffer.alloc(0))).toBeUndefined();
  });
});
