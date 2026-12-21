// OAuth client credentials that carry a SECRET — read from the environment at
// module load, never from source.
//
// The client ids here are public CLI app names, but each is paired with a
// client secret, and a secret in source is a secret published. Each provider is
// configured by ONE pair of variables; when either is missing the provider's
// OAuth is OFF — sign-in disabled for that provider alone, the harbor boots,
// and no built-in value is ever used as a fallback.
//
//   VELA_OAUTH_<PROVIDER>_CLIENT_ID
//   VELA_OAUTH_<PROVIDER>_CLIENT_SECRET
//
// <PROVIDER> is the upper-snake registry id:
//   antigravity · gemini · iflow
//
// The two Google clients (antigravity and gemini) are DIFFERENT apps with
// different secrets and stay separate variables; they are not interchangeable.
// gemini-cli holds no credentials of its own — it reads the gemini client
// through the constants layer, as it always has.

const PROVIDER_KEYS = ["antigravity", "gemini", "iflow"];
const ENV_BACKED = new Set(PROVIDER_KEYS);

/** True when this provider's OAuth client is env-backed — the only providers
 *  whose sign-in can be "off". Public PKCE clients are not, and never are. */
export function isEnvBackedOauth(provider) {
  return ENV_BACKED.has(provider);
}

function envPair(provider) {
  const stem = `VELA_OAUTH_${provider.toUpperCase().replace(/-/g, "_")}`;
  const clientId = (process.env[`${stem}_CLIENT_ID`] || "").trim();
  const clientSecret = (process.env[`${stem}_CLIENT_SECRET`] || "").trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

function build() {
  const out = {};
  for (const provider of PROVIDER_KEYS) {
    const pair = envPair(provider);
    if (pair) out[provider] = pair;
  }
  return out;
}

const clients = build();

/** The credential pair for a provider, or null when it is not configured. */
export function getOauthClient(provider) {
  return clients[provider] || null;
}

/** True when the provider's credential pair is fully configured. */
export function hasOauthClient(provider) {
  return Object.prototype.hasOwnProperty.call(clients, provider);
}

/** Providers whose OAuth is on — every one the environment configured. */
export function configuredOauthProviders() {
  return Object.keys(clients);
}
