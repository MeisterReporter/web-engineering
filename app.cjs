// Start file for Phusion Passenger (the Node.js support of Plesk): it loads CommonJS, the server is an
// ES module, so it is only imported here. Passenger takes over the port the server listens on.
import("./backend/index.js");
