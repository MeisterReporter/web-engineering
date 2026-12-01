import "dotenv/config";
import path from "path";
import {fileURLToPath} from "url";
import {createApp} from "./app.js";
import {openDatabase} from "./db.js";
import {createMailer} from "./mail.js";
import {TileLoader} from "./tiles.js";

const PORT = process.env.PORT || 3000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rootDir = path.resolve(__dirname, "..");

const db = openDatabase(path.resolve(rootDir, process.env.DATABASE_FILE ?? "backend/data/empire.db"));

const app = createApp({
    db,
    sendMail: createMailer(process.env),
    tiles: new TileLoader({
        cacheDir: path.join(path.resolve(rootDir, process.env.CACHE_DIR ?? "backend/cache"), "tiles"),
    }),
    appUrl: process.env.APP_URL ?? "http://localhost:" + PORT,
    secureCookies: process.env.NODE_ENV === "production",
});

app.listen(PORT, () => {
    console.log("Server is running on port " + PORT);
});
