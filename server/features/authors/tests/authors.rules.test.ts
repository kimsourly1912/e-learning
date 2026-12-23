import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { bioSchema, decisionReasonSchema, publicNameSchema, sampleUrlSchema, teachesSchema } from "#shared/authors";
import {
  applicationState,
  newAuthorRefusal,
  nextPublicNameChangeAt,
  PUBLIC_NAME_CHANGE_WAIT_MS,
  publicNameKey,
  publicNameProblem,
  REAPPLY_WAIT_MS,
  reapplyAt,
} from "#server/features/authors/authors.rules";
import { isPublicNameBanned } from "#server/features/profiles";

const parse = (schema: v.GenericSchema<string, string>, value: string) => {
  const result = v.safeParse(schema, value);
  return result.success ? result.output : null;
};

describe("the wait after a rejection", () => {
  it("is 30 days from the decision, and over at the exact moment", () => {
    expect(REAPPLY_WAIT_MS).toBe(30 * 86_400_000);
    expect(reapplyAt({ rejectedAt: null, now: 5 })).toBeNull();
    expect(reapplyAt({ rejectedAt: 1000, now: 1000 + REAPPLY_WAIT_MS - 1 })).toBe(1000 + REAPPLY_WAIT_MS);
    expect(reapplyAt({ rejectedAt: 1000, now: 1000 + REAPPLY_WAIT_MS })).toBeNull();
  });

  it("the header knows pending and rejected; the rest is none", () => {
    expect([null, "pending", "rejected", "approved", "withdrawn"].map((status) => applicationState(status as never))).toEqual(["none", "pending", "rejected", "none", "none"]);
  });
});

describe("public name", () => {
  it("takes 2 to 50 characters in any script, in one clean line", () => {
    expect(parse(publicNameSchema, "  Dara \n Sok ")).toBe("Dara Sok");
    expect(parse(publicNameSchema, "សុខ ដារ៉ា")).toBe("សុខ ដារ៉ា");
    expect(parse(publicNameSchema, "ab")).toBe("ab");
    expect(parse(publicNameSchema, "a".repeat(50))).toHaveLength(50);
    for (const bad of ["a", "a".repeat(51), "   ", "12", "--", "🙂", "🙂🙂"]) expect(parse(publicNameSchema, bad), bad).toBeNull();
  });

  it("drops invisible and control characters, which could hide or reorder text", () => {
    expect(parse(publicNameSchema, "Da\u202Era\u200B So\u0000k")).toBe("Dara Sok");
    expect(parse(publicNameSchema, "a\u200B\u200B")).toBeNull();
  });

  it("uses the nickname word lists, also through spaces, accents and digits", () => {
    for (const bad of ["Fuck You", "f u c k", "Big Shit", "Sh1t Head", "Pórn", "Admin", "ADMIN 7", "Support", "The.Nazi"]) expect(isPublicNameBanned(bad), bad).toBe(true);
    for (const fine of ["Dara Sok", "Siriporn K.", "Therapist Ann", "Yoshito", "សុខ ដារ៉ា", "Admin Learning School", "O'Neil-Smith"]) expect(isPublicNameBanned(fine), fine).toBe(false);
  });
});

describe("the comparable name (decision 0078)", () => {
  it("ignores case, spaces, punctuation and width", () => {
    for (const same of ["Dara Sok", "dara sok", "DARA-SOK", "D.a.r.a  S_o_k!", "Ｄａｒａ Ｓｏｋ"]) expect(publicNameKey(same), same).toBe("darasok");
    expect(publicNameKey("Dara Sok 2")).toBe("darasok2");
    expect(publicNameKey("José")).toBe(publicNameKey("Jose\u0301"));
    expect(publicNameKey("José")).not.toBe(publicNameKey("Jose"));
    expect(publicNameKey("-- !")).toBe("");
  });

  it("keeps Khmer vowels and signs, which are combining marks: other names stay other names", () => {
    expect(publicNameKey("សុខ ដារ៉ា")).toBe("សុខដារ៉ា");
    const names = ["កា", "កិ", "កុ", "កំ", "ក"];
    expect(new Set(names.map(publicNameKey)).size).toBe(names.length);
  });

  it("refuses reserved words, two of them anywhere and the others as a whole word or name, then banned and empty names", () => {
    for (const bad of ["Angder", "Angder Academy", "O.f.f.i.c.i.a.l", "Claude Team", "Support_Desk", "A.D.M.I.N", "AngderSchool", "An-gder", "The Administrators", "Dara (Staff)", "Dara \u2014 Team", "'Admin' Dara", "Administrator", "Support", "STAFF", "Team Dara", "Moderator", "Claude", "Ｃｌａｕｄｅ", "The-Admin", "Claude-Team", "Dara\u2010Support", "Ad-min Dara"]) {
      expect(publicNameProblem(bad), bad).toBe("reserved");
    }
    for (const bad of ["Big Shit", "moderator1", "--"]) expect(publicNameProblem(bad), bad).toBe("not_allowed");
    for (const fine of ["Dara Sok", "សុខ ដារ៉ា", "Yoshito", "Badminton Dara", "Jean-Claude Sok", "Jean\u2010Claude Sok", "Steam Lessons"]) expect(publicNameProblem(fine), fine).toBeNull();
  });
});

describe("the wait between two public names", () => {
  it("is 30 days from the last change; the first change is free", () => {
    expect(PUBLIC_NAME_CHANGE_WAIT_MS).toBe(30 * 86_400_000);
    expect(nextPublicNameChangeAt({ changedAt: null, now: 5 })).toBeNull();
    expect(nextPublicNameChangeAt({ changedAt: 1000, now: 999 + PUBLIC_NAME_CHANGE_WAIT_MS })).toBe(1000 + PUBLIC_NAME_CHANGE_WAIT_MS);
    expect(nextPublicNameChangeAt({ changedAt: 1000, now: 1000 + PUBLIC_NAME_CHANGE_WAIT_MS })).toBeNull();
  });
});

describe("who may become an author", () => {
  it("a verified, unsuspended account that never was one", () => {
    const account = { authorStatus: "none", emailVerified: true, suspendedAt: null } as const;
    const suspendedAt = 5;
    expect(newAuthorRefusal(account)).toBeNull();
    expect(newAuthorRefusal({ ...account, emailVerified: false })).toBe("USER_NOT_VERIFIED");
    expect(newAuthorRefusal({ ...account, suspendedAt })).toBe("USER_SUSPENDED");
    expect(newAuthorRefusal({ ...account, suspendedAt, authorStatus: "active" })).toBe("ALREADY_AUTHOR");
    expect(newAuthorRefusal({ ...account, suspendedAt, authorStatus: "revoked" })).toBe("AUTHOR_REVOKED");
  });
});

describe("the longer texts and the link", () => {
  it("keeps line breaks, drops control characters and holds the limits", () => {
    expect(parse(teachesSchema, " SQL\r\nand\u0000 Git ")).toBe("SQL\nand Git");
    for (const schema of [teachesSchema, decisionReasonSchema]) {
      expect(parse(schema, "x".repeat(500))).toHaveLength(500);
      expect(parse(schema, "x".repeat(501))).toBeNull();
      expect(parse(schema, " \n ")).toBeNull();
    }
    expect(parse(bioSchema, "")).toBe("");
    expect(parse(bioSchema, "x".repeat(501))).toBeNull();
  });

  it("takes an https link up to 300 characters only", () => {
    expect(parse(sampleUrlSchema, " https://example.com/a?b=1 ")).toBe("https://example.com/a?b=1");
    expect(parse(sampleUrlSchema, `https://example.com/${"a".repeat(280)}`)).toHaveLength(300);
    for (const bad of ["", "http://example.com", "javascript:alert(1)", "HTTPS://example.com", "https://", "https://a b.com", "example.com", `https://example.com/${"a".repeat(281)}`]) {
      expect(parse(sampleUrlSchema, bad), bad).toBeNull();
    }
  });
});
