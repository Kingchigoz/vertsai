/**
 * Vertsai's support address. Kept in a plain module, not a "use client" one: a server page that
 * imports a value from a client module gets a client reference in its place, which is how the
 * Privacy and Terms links once showed an error instead of the address.
 */
export const CONTACT_EMAIL = "support@vertsai.com";
