/** Client-side validation helpers matching the FastAPI schemas. */

export const USERNAME_RE = /^[a-zA-Z0-9._@-]{3,40}$/;
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const PINCODE_RE = /^\d{6}$/;
const PHONE_RE = /^\+?[0-9][0-9\s\-()]{6,24}$/;

export function isValidPhone(value: string): boolean {
  const cleaned = value.trim();
  if (!PHONE_RE.test(cleaned)) return false;
  const digits = cleaned.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}
