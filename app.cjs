// Start file for Phusion Passenger (the Node.js support of Plesk): it loads CommonJS, the server is an
// ES module, so it is only imported here. Passenger takes over the port the server listens on.
const fs = require("fs");
const path = require("path");

import("./backend/index.js").catch((error) => {
    // on a hosting without a console the log has to tell why the server didn't start
    const modules = path.join(__dirname, "node_modules");
    const readable = (file) => {
        try {
            fs.accessSync(file, fs.constants.R_OK);
            return "ok";
        } catch (e) {
            return e.code;
        }
    };
    let entries;
    try {
        entries = fs.readdirSync(modules).length;
    } catch (e) {
        entries = e.code;
    }
    console.error(error);
    console.error(`Start failed. Node ${process.version} (${process.execPath}), user ${process.getuid?.()}`);
    console.error(`Folder ${__dirname}, working folder ${process.cwd()}`);
    console.error(
        `node_modules: ${readable(modules)} with ${entries} entries, ` +
            `dotenv: ${readable(path.join(modules, "dotenv", "package.json"))}, ` +
            `express: ${readable(path.join(modules, "express", "package.json"))}`,
    );
    process.exit(1);
});
