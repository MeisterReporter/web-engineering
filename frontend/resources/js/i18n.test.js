import {describe, expect, it} from "vitest";
import de from "../i18n/de.json";
import en from "../i18n/en.json";

function keys(node, prefix = "") {
    return Object.entries(node).flatMap(([key, value]) =>
        typeof value === "object" ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`],
    );
}

describe("language files", () => {
    it("have the same keys", () => {
        expect(keys(en).sort()).toEqual(keys(de).sort());
    });

    it("have no empty texts", () => {
        for (const file of [de, en]) {
            for (const key of keys(file)) {
                const text = key.split(".").reduce((node, part) => node[part], file);
                expect(text.length, key).toBeGreaterThan(0);
            }
        }
    });
});
