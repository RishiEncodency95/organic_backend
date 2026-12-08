/* Telephony passwords and tokens saved from the admin: encrypted at rest (AES-256-GCM), shown only masked */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { env } from "../../config/env";

const key = () => createHash("sha256").update(env.CALLING_SECRET_KEY || `bharat-organic-expo-calling:${env.ACCESS_TOKEN_SECRET}`).digest();

export const seal = (plain: string) => {
  if (!plain) return "";
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v1:${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${data.toString("base64")}`;
};

export const unseal = (sealed: string) => {
  if (!sealed || !sealed.startsWith("v1:")) return sealed || "";
  const [, iv, tag, data] = sealed.split(":");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
};

/** "****************K3YI" */
export const masked = (plain: string) => (plain ? `${"*".repeat(Math.max(4, Math.min(24, plain.length - 4)))}${plain.slice(-4)}` : "");
