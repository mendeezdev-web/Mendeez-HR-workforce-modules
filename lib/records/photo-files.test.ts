import { describe, expect, it } from "vitest";
import { checkPhoto, fromBytea, MAX_PHOTO_BYTES, toBytea, validStation, walkStore } from "./photo-files";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

describe("walkStore", () => {
  it("reads the shop code from a manager and an ASM walk id", () => {
    expect(walkStore("PW-00100010009-2026-11-01")).toBe("00100010009");
    expect(walkStore("PWA-00100010002-2026-12-04")).toBe("00100010002");
  });

  it("refuses anything that is not a walk id", () => {
    expect(walkStore("PW-123-2026-11-01")).toBeNull();
    expect(walkStore("../etc/passwd")).toBeNull();
    expect(walkStore("")).toBeNull();
  });
});

describe("validStation", () => {
  it("accepts station keys and refuses paths or spaces", () => {
    expect(validStation("facade")).toBe(true);
    expect(validStation("maintenance1")).toBe(true);
    expect(validStation("../facade")).toBe(false);
    expect(validStation("")).toBe(false);
  });
});

describe("checkPhoto", () => {
  it("accepts a JPEG", () => {
    expect(checkPhoto("image/jpeg", JPEG)).toBeNull();
  });

  it("refuses the wrong type, empty files, oversize files and non-JPEG bytes", () => {
    expect(checkPhoto("image/png", JPEG)).toBe("Send the photo as JPEG");
    expect(checkPhoto("image/jpeg", Buffer.alloc(0))).toBe("Empty photo");
    expect(checkPhoto("image/jpeg", Buffer.concat([JPEG, Buffer.alloc(MAX_PHOTO_BYTES)]))).toBe("Photo too large (max 4 MB)");
    expect(checkPhoto("image/jpeg", Buffer.from("hello world"))).toBe("That is not a JPEG photo");
  });
});

describe("bytea encoding", () => {
  it("round-trips the bytes through the PostgREST hex form", () => {
    const text = toBytea(JPEG);
    expect(text.startsWith("\\x")).toBe(true);
    expect(fromBytea(text).equals(JPEG)).toBe(true);
  });

  it("refuses a value that is not hex bytea", () => {
    expect(() => fromBytea("ffd8")).toThrow();
  });
});
