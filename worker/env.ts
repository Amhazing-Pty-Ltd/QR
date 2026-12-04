export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** The one origin the app is served from. Links and Origin checks use it, never the request's Host. */
  APP_URL: string;
  ENVIRONMENT: "local" | "dev" | "production";
  BETTER_AUTH_SECRET: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** "1" offers throwaway demo accounts. Refused in production whatever it says. */
  DEMO_LOGINS?: string;
  /** Workers Rate Limiting bindings. Optional so a missing binding degrades, not crashes. */
  RL_AUTH?: RateLimit;
  RL_WRITE?: RateLimit;
  /** Per-address limit on the public share route. */
  RL_PUBLIC?: RateLimit;
}
