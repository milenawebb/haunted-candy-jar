/**
 * Pure builders for `tel:`, `sms:` and `mailto:` links. Values are sanitized
 * and encoded, so a stored phone or email can never inject extra URL parts.
 * Opening a link never logs a contact (Req 5.11).
 */
import { EMAIL_PATTERN } from '../people/personTypes';

/** Keeps only digits, `+`, `*` and `#`. */
export function sanitizePhone(phone: string): string {
  return phone.replace(/[^0-9+*#]/g, '');
}

/** True when the phone has at least one digit after sanitizing. */
export function hasDialablePhone(phone: string): boolean {
  return /\d/.test(sanitizePhone(phone));
}

/** True when the trimmed email looks like name@example.com. */
export function hasEmail(email: string): boolean {
  const e = email.trim();
  return e.length > 0 && EMAIL_PATTERN.test(e);
}

export function telLink(phone: string): string | null {
  return hasDialablePhone(phone) ? `tel:${encodeURIComponent(sanitizePhone(phone))}` : null;
}

/**
 * `sms:` link, optionally with a prefilled body. `?&body=` is the form both
 * iOS and Android read; the user still reviews and sends it in their app.
 */
export function smsLink(phone: string, body?: string): string | null {
  if (!hasDialablePhone(phone)) return null;
  const base = `sms:${encodeURIComponent(sanitizePhone(phone))}`;
  return body ? `${base}?&body=${encodeURIComponent(body)}` : base;
}

/**
 * `mailto:` link. The local part and the domain are encoded separately so the
 * `@` stays readable for every mail app. Optional subject and body go in the
 * query, encoded.
 */
export function mailtoLink(email: string, fields: { subject?: string; body?: string } = {}): string | null {
  if (!hasEmail(email)) return null;
  const e = email.trim();
  const at = e.lastIndexOf('@');
  const address = `${encodeURIComponent(e.slice(0, at))}@${encodeURIComponent(e.slice(at + 1))}`;
  const query = (['subject', 'body'] as const)
    .filter((k) => fields[k] !== undefined && fields[k] !== '')
    .map((k) => `${k}=${encodeURIComponent(fields[k] as string)}`)
    .join('&');
  return query ? `mailto:${address}?${query}` : `mailto:${address}`;
}
