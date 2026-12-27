import bcrypt from "bcryptjs";

/**
 * Coût bcrypt : 12 → environ 250 ms sur un serveur modeste.
 * Assez lent pour gêner une attaque, assez rapide pour une connexion normale.
 */
export const BCRYPT_COST = 12;

/** Longueur maximale : bcrypt ignore silencieusement au-delà de 72 octets. */
export const PASSWORD_MAX_LENGTH = 72;
export const PASSWORD_MIN_LENGTH = 8;

export async function hashPassword(password: string): Promise<string> {
  if (password.length > PASSWORD_MAX_LENGTH) {
    throw new Error("Mot de passe trop long");
  }
  return bcrypt.hash(password, BCRYPT_COST);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (!password || password.length > PASSWORD_MAX_LENGTH) return false;
  try {
    return await bcrypt.compare(password, hash);
  } catch {
    return false;
  }
}
