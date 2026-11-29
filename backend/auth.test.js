import {beforeEach, describe, expect, it} from "vitest";
import request from "supertest";
import {createTestApp, loginAs, PASSWORD} from "./testapp.js";

function tokenFromMail(mail, param) {
    return new RegExp(`${param}=([0-9a-f]+)`).exec(mail.text)[1];
}

describe("auth api", () => {
    let app, db, mails;

    beforeEach(() => {
        ({app, db, mails} = createTestApp());
    });

    it("answers on /api", async () => {
        const res = await request(app).get("/api").expect(200);
        expect(res.body).toEqual({version: "1.0.0", status: "ok"});
    });

    it("registers, verifies and logs in", async () => {
        await request(app)
            .post("/api/auth/register")
            .send({username: "anna", email: "anna@test.de", password: PASSWORD})
            .expect(201);
        expect(mails).toHaveLength(1);

        const login = await request(app).post("/api/auth/login").send({username: "anna", password: PASSWORD});
        expect(login.status).toBe(403);
        expect(login.body.error).toBe("not_verified");

        const token = tokenFromMail(mails[0], "token");
        await request(app).get(`/api/auth/verify?token=${token}`).expect(302).expect("Location", "/?verified=1");

        const agent = request.agent(app);
        const res = await agent.post("/api/auth/login").send({username: "anna", password: PASSWORD}).expect(200);
        expect(res.headers["set-cookie"][0]).toMatch(/HttpOnly/);
        const me = await agent.get("/api/me").expect(200);
        expect(me.body.username).toBe("anna");
    });

    it("rejects invalid registrations with the shared rules", async () => {
        const res = await request(app)
            .post("/api/auth/register")
            .send({username: "anna", email: "anna@test.de", password: "tooweakpassword"})
            .expect(400);
        expect(res.body.error).toBe("password_too_weak");

        await request(app)
            .post("/api/auth/register")
            .send({username: "a b", email: "anna@test.de", password: PASSWORD})
            .expect(400);
    });

    it("does not allow duplicate names or mails", async () => {
        await request(app)
            .post("/api/auth/register")
            .send({username: "anna", email: "anna@test.de", password: PASSWORD});
        const sameName = await request(app)
            .post("/api/auth/register")
            .send({username: "ANNA", email: "other@test.de", password: PASSWORD});
        expect(sameName.body.error).toBe("username_taken");
        const sameMail = await request(app)
            .post("/api/auth/register")
            .send({username: "bert", email: "anna@test.de", password: PASSWORD});
        expect(sameMail.body.error).toBe("email_taken");
    });

    it("rejects wrong passwords", async () => {
        await loginAs(app, db, "anna");
        const res = await request(app).post("/api/auth/login").send({username: "anna", password: "Wrong.Horse12"});
        expect(res.status).toBe(401);
        expect(res.body.error).toBe("invalid_credentials");
    });

    it("rejects expired verification tokens and can resend them", async () => {
        await request(app)
            .post("/api/auth/register")
            .send({username: "anna", email: "anna@test.de", password: PASSWORD});
        db.prepare("UPDATE tokens SET expires_at = 0").run();
        await request(app)
            .get(`/api/auth/verify?token=${tokenFromMail(mails[0], "token")}`)
            .expect("Location", /verified=0/);

        await request(app).post("/api/auth/resend").send({email: "anna@test.de"}).expect(200);
        expect(mails).toHaveLength(2);
        await request(app)
            .get(`/api/auth/verify?token=${tokenFromMail(mails[1], "token")}`)
            .expect("Location", "/?verified=1");
    });

    it("resets the password once per token", async () => {
        await loginAs(app, db, "anna");
        await request(app).post("/api/auth/forgot").send({email: "anna@test.de"}).expect(200);
        const token = tokenFromMail(mails.at(-1), "reset");

        await request(app).post("/api/auth/reset").send({token, password: "New.Password99"}).expect(200);
        await request(app).post("/api/auth/reset").send({token, password: "New.Password99"}).expect(400);
        await request(app).post("/api/auth/login").send({username: "anna", password: "New.Password99"}).expect(200);
    });

    it("logs out", async () => {
        const agent = await loginAs(app, db, "anna");
        await agent.post("/api/auth/logout").expect(200);
        const res = await agent.get("/api/me").expect(401);
        expect(res.body).toEqual({error: "unauthorized"});
    });
});

describe("account api", () => {
    it("changes language and password and deletes the account", async () => {
        const {app, db} = createTestApp();
        const agent = await loginAs(app, db, "anna");

        await agent.patch("/api/me").send({language: "en"}).expect(200);
        await agent.patch("/api/me").send({language: "fr"}).expect(400);
        expect((await agent.get("/api/me")).body.language).toBe("en");

        await agent.patch("/api/me").send({oldPassword: "nope", newPassword: "New.Password99"}).expect(403);
        await agent.patch("/api/me").send({oldPassword: PASSWORD, newPassword: "New.Password99"}).expect(200);

        await agent.delete("/api/me").send({password: "New.Password99"}).expect(200);
        expect(db.prepare("SELECT COUNT(*) FROM users").pluck().get()).toBe(0);
    });
});

describe("mails", () => {
    it("are sent in the language of the player", async () => {
        const {app, mails} = createTestApp();
        await request(app)
            .post("/api/auth/register")
            .send({username: "emma", email: "emma@test.de", password: PASSWORD, language: "en"})
            .expect(201);
        expect(mails[0].subject).toMatch(/Confirm/);
        await request(app)
            .post("/api/auth/register")
            .send({username: "fritz", email: "fritz@test.de", password: PASSWORD})
            .expect(201);
        expect(mails[1].subject).toMatch(/bestätigen/);
    });
});
