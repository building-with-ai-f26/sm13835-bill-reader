// Reads Census shapefiles (zipped .shp + .dbf) in memory with Node's built-in zlib; no packages.
// Shared by scripts/build-us-map.js and scripts/add-place-facts.js.
const zlib = require('zlib');

// ---- Reading a zip file (stored or deflated entries) with Node's built-in zlib.
function unzip(buf) {
  const files = {};
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('Not a zip file');
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0, n = buf.readUInt16LE(eocd + 10); i < n; i++) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extra = buf.readUInt16LE(p + 30);
    const comment = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    files[name] = method === 8 ? zlib.inflateRawSync(data) : data;
    p += 46 + nameLen + extra + comment;
  }
  return files;
}

// ---- Shapefile attributes (.dbf): one object per record.
function readDbf(buf) {
  const count = buf.readUInt32LE(4);
  const headerLen = buf.readUInt16LE(8);
  const recordLen = buf.readUInt16LE(10);
  const fields = [];
  for (let p = 32; buf[p] !== 0x0d; p += 32) {
    fields.push({ name: buf.toString('latin1', p, p + 11).replace(/\0.*$/, ''), len: buf[p + 16] });
  }
  const rows = [];
  for (let i = 0; i < count; i++) {
    let p = headerLen + i * recordLen + 1; // first byte is the deleted flag
    const row = {};
    for (const f of fields) { row[f.name] = buf.toString('latin1', p, p + f.len).trim(); p += f.len; }
    rows.push(row);
  }
  return rows;
}

// ---- Shapefile geometry (.shp): polygons as lists of rings of [lon, lat].
function readShp(buf) {
  const shapes = [];
  let p = 100;
  while (p < buf.length) {
    const words = buf.readInt32BE(p + 4);
    const type = buf.readInt32LE(p + 8);
    const rings = [];
    if (type === 5) {
      const numParts = buf.readInt32LE(p + 44);
      const numPoints = buf.readInt32LE(p + 48);
      const parts = [];
      for (let i = 0; i < numParts; i++) parts.push(buf.readInt32LE(p + 52 + i * 4));
      const pts = p + 52 + numParts * 4;
      for (let i = 0; i < numParts; i++) {
        const ring = [];
        for (let j = parts[i]; j < (i + 1 < numParts ? parts[i + 1] : numPoints); j++) {
          ring.push([buf.readDoubleLE(pts + j * 16), buf.readDoubleLE(pts + j * 16 + 8)]);
        }
        rings.push(ring);
      }
    }
    shapes.push(rings);
    p += 8 + words * 2;
  }
  return shapes;
}

// Downloads a Census cartographic boundary zip and returns its records and shapes, in the same order.
async function loadShapefile(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const files = unzip(Buffer.from(await response.arrayBuffer()));
  const base = url.split('/').pop().replace(/\.zip$/, '');
  return { rows: readDbf(files[`${base}.dbf`]), shapes: readShp(files[`${base}.shp`]) };
}

module.exports = { unzip, readDbf, readShp, loadShapefile };
