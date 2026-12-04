export function validatePassword(p: string) {
  if (p.length < 8) return "Use at least 8 characters";
  if (!/\d/.test(p)) return "Include at least one number";
  if (!/[A-Z]/.test(p)) return "Include at least one uppercase letter";
  return null;
}
export const isEmail = (s: string) => /^\S+@\S+\.\S+$/.test(s.trim());
