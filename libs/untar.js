'use strict';

/**
 * Minimal TAR parser.
 * Parses a Uint8Array containing uncompressed TAR data.
 * Returns an array of { name: string, size: number, data: Uint8Array } for regular files.
 */
function parseTar(bytes) {
  const entries = [];
  const dec = new TextDecoder('utf-8', { fatal: false });

  /** Read a null-terminated string from a fixed-width field. */
  const readStr = (start, len) => {
    const slice = bytes.subarray(start, start + len);
    let end = slice.indexOf(0);
    if (end === -1) end = len;
    return dec.decode(slice.subarray(0, end));
  };

  let offset = 0;

  while (offset + 512 <= bytes.length) {
    // Two consecutive all-zero 512-byte blocks mark end-of-archive.
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (bytes[offset + i] !== 0) { allZero = false; break; }
    }
    if (allZero) break;

    // TAR header fields (POSIX/UStar layout)
    const name      = readStr(offset + 0,   100);
    const sizeField = readStr(offset + 124,  12).trim();
    const typeFlag  = String.fromCharCode(bytes[offset + 156]);
    const magic     = readStr(offset + 257,   6);  // "ustar" for POSIX
    const prefix    = readStr(offset + 345, 155);  // only valid in UStar

    const size = sizeField ? parseInt(sizeField, 8) : 0;

    // Reconstruct full path
    const isUstar = magic.startsWith('ustar');
    const cleanPrefix = isUstar ? prefix.replace(/\0/g, '') : '';
    const rawName = (cleanPrefix ? cleanPrefix + '/' : '') + name;
    const cleanName = rawName.replace(/\0/g, '').replace(/^\.\//, '');

    offset += 512; // advance past header

    // Only extract regular files ('0', '\0', or empty type = regular)
    const isRegular = typeFlag === '0' || typeFlag === '\0' || typeFlag === '';
    const isDir = cleanName.endsWith('/') || typeFlag === '5';

    if (isRegular && !isDir && cleanName && !isNaN(size) && size >= 0) {
      entries.push({
        name: cleanName,
        size,
        data: new Uint8Array(bytes.buffer, bytes.byteOffset + offset, size),
      });
    }

    // Advance past file content (rounded up to 512-byte blocks)
    offset += Math.ceil(size / 512) * 512;
  }

  return entries;
}
