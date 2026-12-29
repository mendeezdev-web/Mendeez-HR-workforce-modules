/** The outside of a JPEG with this size, for tests: a real header and end marker with nothing drawn between them. */
export function jpeg(width: number, height: number, bytes = 60_000): Buffer {
  const head = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0]);
  return Buffer.concat([head, Buffer.alloc(bytes - head.length - 2, 1), Buffer.from([0xff, 0xd9])]);
}
