import { describe, expect, it } from "vitest";

import { changePasswordSchema, loginSchema, registerSchema } from "@/lib/validation";

const validRegistration = {
  name: "Aminata Ouédraogo",
  email: "aminata@example.com",
  password: "Boutika2026",
  shopName: "Chez Aminata",
};

describe("registerSchema", () => {
  it("accepte une inscription valide et normalise l'email", () => {
    const result = registerSchema.safeParse({ ...validRegistration, email: "  Aminata@Example.COM " });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.email).toBe("aminata@example.com");
  });

  it("refuse un email invalide", () => {
    const result = registerSchema.safeParse({ ...validRegistration, email: "pas-un-email" });
    expect(result.success).toBe(false);
  });

  it("refuse un mot de passe trop court", () => {
    const result = registerSchema.safeParse({ ...validRegistration, password: "Bk26" });
    expect(result.success).toBe(false);
  });

  it("refuse un mot de passe sans chiffre", () => {
    const result = registerSchema.safeParse({ ...validRegistration, password: "BoutikaSecrete" });
    expect(result.success).toBe(false);
  });

  it("refuse un mot de passe sans lettre", () => {
    const result = registerSchema.safeParse({ ...validRegistration, password: "1234567890" });
    expect(result.success).toBe(false);
  });

  it("refuse les mots de passe les plus courants", () => {
    const result = registerSchema.safeParse({ ...validRegistration, password: "password1" });
    expect(result.success).toBe(false);
  });

  it("refuse un nom de boutique vide", () => {
    const result = registerSchema.safeParse({ ...validRegistration, shopName: "  " });
    expect(result.success).toBe(false);
  });
});

describe("loginSchema", () => {
  it("accepte un email et un mot de passe quelconques mais non vides", () => {
    expect(loginSchema.safeParse({ email: "a@b.com", password: "x" }).success).toBe(true);
    expect(loginSchema.safeParse({ email: "a@b.com", password: "" }).success).toBe(false);
  });
});

describe("changePasswordSchema", () => {
  it("refuse une confirmation différente", () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: "Ancien2026",
      newPassword: "Nouveau2026",
      confirmPassword: "Nouveau2027",
    });
    expect(result.success).toBe(false);
  });

  it("refuse un nouveau mot de passe identique à l'ancien", () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: "Boutika2026",
      newPassword: "Boutika2026",
      confirmPassword: "Boutika2026",
    });
    expect(result.success).toBe(false);
  });

  it("accepte un changement cohérent", () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: "Ancien2026",
      newPassword: "Nouveau2026",
      confirmPassword: "Nouveau2026",
    });
    expect(result.success).toBe(true);
  });
});
