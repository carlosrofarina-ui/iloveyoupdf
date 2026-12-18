/** Read just the root MAPI property table and message class. Never unpack attachments.
 * MS-CFB sectors are addressed through the FAT, streams under 4096 bytes through the mini FAT.
 * Bound every chain by the file size and reject cycles, even in malformed directory trees.
 */
export function inspectMsg(bytes: Uint8Array): "mail" | "invalid" | "missing_date" {
  try {
    const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (b.subarray(0, 8).toString("hex") !== "d0cf11e0a1b11ae1" || b.readUInt16LE(28) !== 0xfffe) return "invalid";
    const version = b.readUInt16LE(26);
    const size = version === 3 ? 512 : version === 4 ? 4096 : 0;
    if (!size || 2 ** b.readUInt16LE(30) !== size || b.length % size || b.readUInt16LE(32) !== 6 || b.readUInt32LE(56) !== 4096) return "invalid";
    const count = b.length / size - 1;
    function sector(id: number) {
      if (id < 0 || id >= count) throw new Error("Invalid sector");
      return b.subarray((id + 1) * size, (id + 2) * size);
    }
    const fatCount = b.readUInt32LE(44);
    if (!fatCount || fatCount > count) return "invalid";
    const fat: Buffer[] = [];
    let difat = b.subarray(76, 512);
    let next = b.readInt32LE(68);
    while (fat.length < fatCount) {
      for (let i = 0; i < difat.length && fat.length < fatCount; i += 4) fat.push(sector(difat.readInt32LE(i)));
      if (fat.length === fatCount) break;
      const page = sector(next);
      difat = page.subarray(0, size - 4);
      next = page.readInt32LE(size - 4);
    }
    function chain(id: number, limit: number) {
      const seen = new Set<number>();
      const pages: Buffer[] = [];
      while (id !== -2) {
        if (seen.has(id) || pages.length >= limit) throw new Error("Invalid chain");
        seen.add(id);
        pages.push(sector(id));
        id = fat[Math.floor(id * 4 / size)].readInt32LE(id * 4 % size);
      }
      return pages;
    }
    const directory = chain(b.readInt32LE(48), count);
    function entry(id: number) {
      const offset = id * 128 % size;
      return directory[Math.floor(id * 128 / size)].subarray(offset, offset + 128);
    }
    const root = entry(0);
    if (root[66] !== 5) return "invalid";
    const pending = [root.readInt32LE(76)];
    const visited = new Set<number>();
    const streams = new Map<string, Buffer>();
    while (pending.length) {
      const id = pending.pop()!;
      if (id === -1) continue;
      if (id <= 0 || visited.has(id)) return "invalid";
      visited.add(id);
      const e = entry(id);
      pending.push(e.readInt32LE(68), e.readInt32LE(72));
      if (e[66] === 2) streams.set(e.toString("utf16le", 0, e.readUInt16LE(64) - 2).toUpperCase(), e);
    }
    function read(e: Buffer, max: number) {
      const length = e.readUInt32LE(120);
      if (!length || length > max) throw new Error("Invalid stream size");
      let id = e.readInt32LE(116);
      if (length >= 4096) {
        const pages = chain(id, Math.ceil(length / size));
        if (pages.length * size < length) throw new Error("Short stream");
        return Buffer.concat(pages, length);
      }
      const miniFat = chain(b.readInt32LE(60), count);
      const mini = chain(root.readInt32LE(116), count);
      const data = Buffer.alloc(length);
      for (let i = 0; i < length; i += 64) {
        if (id < 0 || id * 64 >= root.readUInt32LE(120)) throw new Error("Invalid mini sector");
        const offset = id * 64 % size;
        mini[Math.floor(id * 64 / size)].copy(data, i, offset, offset + 64);
        id = miniFat[Math.floor(id * 4 / size)].readInt32LE(id * 4 % size);
      }
      if (id !== -2) throw new Error("Invalid mini chain");
      return data;
    }
    const table = streams.get("__PROPERTIES_VERSION1.0");
    if (!table) return "invalid";
    const props = read(table, 32 + 65536 * 16);
    if (props.length < 48 || props.length % 16) return "invalid";
    let mail = false, dated = false;
    for (let p = 32; p < props.length; p += 16) {
      const tag = props.readUInt32LE(p);
      if (tag === 0x001a001f || tag === 0x001a001e) {
        const cls = streams.get(tag === 0x001a001f ? "__SUBSTG1.0_001A001F" : "__SUBSTG1.0_001A001E");
        if (!cls || mail) return "invalid";
        const name = read(cls, 1024).toString(tag === 0x001a001f ? "utf16le" : "latin1").replace(/\0+$/, "");
        if (!/^IPM\.Note(?:\.|$)/i.test(name)) return "invalid";
        mail = true;
      }
      if ([0x00390040, 0x0e060040, 0x30070040, 0x30080040].includes(tag) && props.readBigUInt64LE(p + 8) > 0n) dated = true;
    }
    if (!mail) return "invalid";
    return dated ? "mail" : "missing_date";
  } catch {
    return "invalid";
  }
}
