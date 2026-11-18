import request from "supertest";
import {createApp} from "./app.js";
import {openDatabase} from "./db.js";

const PASSWORD = "Correct.Horse1";

/**
 * Creates the app with an in-memory database. Mails are collected in `mails` instead of being sent.
 */
export function createTestApp(options = {}) {
    const db = openDatabase(":memory:");
    const mails = [];
    const app = createApp({
        db,
        sendMail: async (mail) => {
            mails.push(mail);
        },
        ...options,
    });
    return {app, db, mails};
}

/**
 * Registers, verifies and logs in a user. Returns a supertest agent that keeps the session cookie.
 */
export async function loginAs(app, db, username) {
    await request(app)
        .post("/api/auth/register")
        .send({username, email: `${username}@test.de`, password: PASSWORD});
    db.prepare("UPDATE users SET verified = 1 WHERE username = ?").run(username);
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({username, password: PASSWORD}).expect(200);
    return agent;
}

export {PASSWORD};
