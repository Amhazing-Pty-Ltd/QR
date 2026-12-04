export type Ecc = "L" | "M" | "Q" | "H";

export interface QrStyle {
  fg: string; // #rrggbb
  bg: string; // #rrggbb
  ecc: Ecc;
  logo: boolean;
}

export const DEFAULT_STYLE: QrStyle = { fg: "#000000", bg: "#ffffff", ecc: "M", logo: false };

export interface SavedCode {
  id: string;
  label: string;
  url: string;
  createdAt: string;
  updatedAt: string;
}

export interface Profile {
  displayName: string;
  defaultCodeId: string | null;
  style: QrStyle;
}

export interface MePayload {
  user: { name: string; email: string };
  profile: Profile;
  /** True for a throwaway demo account (dev site and local only). */
  demo: boolean;
}

export interface AuthConfig {
  google: boolean;
  demo: boolean;
}
