import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import {fileURLToPath} from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, "db", "migrations");

/**
 * Opens the SQLite database and applies all migrations that were not applied yet.
 * Migrations are the numbered .sql files in db/migrations and run in file name order.
 *
 * @param {string} file - Path of the database file or ":memory:" (used by the tests).
 * @returns {Database.Database}
 */
export function openDatabase(file) {
    if (file !== ":memory:") {
        fs.mkdirSync(path.dirname(file), {recursive: true});
    }
    const db = new Database(file);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");

    db.exec("CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
    const applied = new Set(db.prepare("SELECT name FROM migrations").pluck().all());

    const files = fs
        .readdirSync(MIGRATIONS_DIR)
        .filter((f) => f.endsWith(".sql"))
        .sort();
    for (const name of files) {
        if (applied.has(name)) continue;
        const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, name), "utf8");
        db.transaction(() => {
            db.exec(sql);
            db.prepare("INSERT INTO migrations (name, applied_at) VALUES (?, ?)").run(name, Date.now());
        })();
        if (file !== ":memory:") {
            console.log("openDatabase: applied migration " + name);
        }
    }
    return db;
}
