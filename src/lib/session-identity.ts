// This is an account-consistency guard, not authentication. Only the signed
// HttpOnly cookie determines who is authenticated on the server.
export const EXPECTED_ACCOUNT_HEADER = "x-amora-expected-account";
export const SESSION_CHANGE_KEY = "amora-session-changed";
export const GUEST_CART_KEY = "amora-cart";
export const GUEST_CART_TRANSFER_KEY = "amora-cart-transfer";
export function accountMarker(id?: string | null) {
  return id || "guest";
}
export function expectedAccountMatches(expected: string | null, authenticatedId?: string | null, required = true) {
  return expected === null ? !required : expected === accountMarker(authenticatedId);
}
export function cartStorageKey(id?: string | null) {
  return id ? "amora-cart-user:" + id : GUEST_CART_KEY;
}
export function sameAccount(a: { id: string; role: string } | null, b: { id: string; role: string } | null) {
  return a === null || b === null ? a === b : a.id === b.id && a.role === b.role;
}
export const ACCOUNT_CHANGED_MESSAGE = "Sua conta foi alterada em outra aba. Atualize a página e confira qual conta está ativa antes de continuar.";
