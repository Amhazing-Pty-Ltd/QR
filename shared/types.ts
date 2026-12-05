export type Ecc = "L" | "M" | "Q" | "H";

export interface QrStyle {
  fg: string; // #rrggbb
  bg: string; // #rrggbb
  ecc: Ecc;
  logo: boolean;
  /** PNG download size in pixels. */
  size: PngSize;
}

export const PNG_SIZES = [512, 1024, 2048] as const;
export type PngSize = (typeof PNG_SIZES)[number];

/** The Amhazing bulb is on by default, which needs the highest error correction. */
export const DEFAULT_STYLE: QrStyle = { fg: "#000000", bg: "#ffffff", ecc: "H", logo: true, size: 1024 };

/** A code its owner has chosen to share at /@handle/name. */
export interface CodeShare {
  /** The short name in the address. */
  name: string;
  /** Show the owner's display name on the shared page (off unless they tick it). */
  showName: boolean;
}

export interface SavedCode {
  id: string;
  label: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  share: CodeShare | null;
}

/** An address read with the scanner and kept, so it shows up on the owner's other devices. */
export interface Bookmark {
  id: string;
  label: string;
  url: string;
  /** When it was saved, or last scanned again. */
  createdAt: string;
}

/** What anyone visiting /@handle/name gets: a view model, never a row. */
export interface SharedCodeView {
  handle: string;
  name: string;
  label: string;
  url: string;
  style: QrStyle;
  /** The owner's chosen display name, only when they ticked "show my name". Never their Google name. */
  sharedBy: string | null;
}

/** /@handle: the codes that person has chosen to share, and nothing else. */
export interface SharedListView {
  handle: string;
  style: QrStyle;
  codes: { name: string; label: string; url: string }[];
}

export interface Profile {
  displayName: string;
  /** Public handle for shared codes (lower case), or null if none chosen. */
  handle: string | null;
  /** Share each newly saved code straight away (needs a handle). Off by default. */
  shareByDefault: boolean;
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

/** What a restore from a data export did. */
export interface ImportResult {
  added: number;
  /** Already in the account (same label and address). */
  duplicates: number;
  /** Not a valid label or http(s) address. */
  invalid: number;
  /** Past the per-account limit. */
  overLimit: number;
  /** Bookmarks added (ones already in the account are skipped). */
  bookmarksAdded: number;
  profile: Profile;
}
