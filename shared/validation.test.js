import {describe, expect, it} from "vitest";
import {checkEmail, checkPassword, checkUsername} from "./validation.js";

describe("validation", () => {
    it("checks usernames", () => {
        expect(checkUsername("Pixel_Pendler")).toBe(null);
        expect(checkUsername("")).toBe("username_empty");
        expect(checkUsername("ab")).toBe("invalid_username");
        expect(checkUsername("with space")).toBe("invalid_username");
    });

    it("checks emails", () => {
        expect(checkEmail("pixel@beispiel.de")).toBe(null);
        expect(checkEmail("pixel@beispiel")).toBe("invalid_email");
        expect(checkEmail(" ")).toBe("email_empty");
    });

    it("checks passwords", () => {
        expect(checkPassword("Short1!")).toBe("password_too_short");
        expect(checkPassword("alllowercase1!")).toBe("password_too_weak");
        expect(checkPassword("NoSpecialChar123")).toBe("password_too_weak");
        expect(checkPassword("Has-Minus-Not-Allowed1")).toBe("password_too_weak");
        expect(checkPassword("Correct.Horse1")).toBe(null);
    });
});
