// Packs everything the server needs into release/oepnv-empire-<date>.zip, after `vite build`:
// the backend, the shared code, the built frontend and the language files (the mails use them).
// The zip can be uploaded and unpacked in the file manager of a hosting panel, see README.
import fs from "fs";
import path from "path";
import zlib from "zlib";

const root = path.resolve(import.meta.dirname, "..");
const outDir = path.join(root, "release");

// files and folders that go into the package, the tests and the local data stay out
const INCLUDE = [
    "package.json",
    "package-lock.json",
    "app.cjs",
    ".env.example",
    "README.md",
    "backend",
    "shared",
    "frontend/dist",
    "frontend/resources/i18n",
];
const SKIP = [/\.test\.js$/, /^backend\/testapp\.js$/, /^backend\/data\//, /^backend\/cache\//];

function collect(relative) {
    const full = path.join(root, relative);
    if (!fs.existsSync(full)) return [];
    if (fs.statSync(full).isDirectory()) {
        return fs.readdirSync(full).flatMap((name) => collect(path.posix.join(relative, name)));
    }
    return SKIP.some((pattern) => pattern.test(relative)) ? [] : [relative];
}

// date and time of the files in the old DOS format of zip
function dosTime(date) {
    const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
    const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    return {time, day};
}

/**
 * A plain zip file: every file deflated, names in UTF-8, then the central directory.
 */
function zip(files, extra = {}) {
    const parts = [];
    const directory = [];
    let offset = 0;
    for (const name of [...files, ...Object.keys(extra)]) {
        const data = extra[name] != null ? Buffer.from(extra[name]) : fs.readFileSync(path.join(root, name));
        const packed = zlib.deflateRawSync(data, {level: 9});
        const crc = zlib.crc32(data);
        const {time, day} = dosTime(extra[name] != null ? new Date() : fs.statSync(path.join(root, name)).mtime);
        const fileName = Buffer.from(name, "utf8");

        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0x0800, 6);
        local.writeUInt16LE(8, 8);
        local.writeUInt16LE(time, 10);
        local.writeUInt16LE(day, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(packed.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(fileName.length, 26);
        parts.push(local, fileName, packed);

        const entry = Buffer.alloc(46);
        entry.writeUInt32LE(0x02014b50, 0);
        // made on unix, so the rights of the files come along
        entry.writeUInt16LE((3 << 8) | 20, 4);
        entry.writeUInt16LE(20, 6);
        entry.writeUInt16LE(0x0800, 8);
        entry.writeUInt16LE(8, 10);
        entry.writeUInt16LE(time, 12);
        entry.writeUInt16LE(day, 14);
        entry.writeUInt32LE(crc, 16);
        entry.writeUInt32LE(packed.length, 20);
        entry.writeUInt32LE(data.length, 24);
        entry.writeUInt16LE(fileName.length, 28);
        entry.writeUInt32LE((0o100644 << 16) >>> 0, 38);
        entry.writeUInt32LE(offset, 42);
        directory.push(entry, fileName);

        offset += local.length + fileName.length + packed.length;
    }
    const size = directory.reduce((sum, part) => sum + part.length, 0);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    const count = files.length + Object.keys(extra).length;
    end.writeUInt16LE(count, 8);
    end.writeUInt16LE(count, 10);
    end.writeUInt32LE(size, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...parts, ...directory, end]);
}

if (!fs.existsSync(path.join(root, "frontend", "dist", "index.html"))) {
    console.error("frontend/dist is missing, run `npm run build` first");
    process.exit(1);
}
const files = INCLUDE.flatMap(collect);
// npm on the server: no build scripts (better-sqlite3 brings its compiled files, there is no compiler on a
// hosting) and no tools of the development
const NPMRC = "ignore-scripts=true\nomit=dev\n";
const now = new Date();
const two = (n) => String(n).padStart(2, "0");
const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;
const target = path.join(outDir, `oepnv-empire-${stamp}.zip`);
fs.mkdirSync(outDir, {recursive: true});
fs.writeFileSync(target, zip(files, {".npmrc": NPMRC}));
console.log(`${files.length + 1} files packed into ${path.relative(root, target)}`);
