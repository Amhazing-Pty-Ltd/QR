import { createTheme, type MantineColorsTuple } from "@mantine/core";

// Amhazing yellow (#FFE800) is the accent; ink is black. Dark mode follows
// the device (house standard: no toggle).
const yellow: MantineColorsTuple = ["#fffde0", "#fff9c2", "#fff38a", "#ffee52", "#ffea2b", "#ffe800", "#e6d100", "#b3a300", "#807400", "#4d4600"];

export const theme = createTheme({
  primaryColor: "dark",
  // Near-black buttons on light, near-white on dark, text contrast automatic:
  // a dark filled button on a dark page was nearly invisible.
  primaryShade: { light: 9, dark: 0 },
  autoContrast: true,
  colors: { amyellow: yellow },
  fontFamily: "'Atkinson Hyperlegible', system-ui, sans-serif",
  headings: { fontFamily: "'Atkinson Hyperlegible', system-ui, sans-serif" },
  defaultRadius: "md",
  respectReducedMotion: true,
  focusRing: "always",
});
