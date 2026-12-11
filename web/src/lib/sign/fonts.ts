import { Caveat, Dancing_Script, Great_Vibes, Homemade_Apple } from "next/font/google";

// Handwriting fonts for typed signatures; only downloaded on the sign page.
const caveat = Caveat({ subsets: ["latin"], weight: ["600"], display: "swap" });
const dancing = Dancing_Script({ subsets: ["latin"], weight: ["600"], display: "swap" });
const vibes = Great_Vibes({ subsets: ["latin"], weight: ["400"], display: "swap" });
const apple = Homemade_Apple({ subsets: ["latin"], weight: ["400"], display: "swap" });

export const HAND_FONTS = [
  { id: "caveat", label: "Caveat", family: caveat.style.fontFamily, weight: 600 },
  { id: "dancing", label: "Dancing Script", family: dancing.style.fontFamily, weight: 600 },
  { id: "vibes", label: "Great Vibes", family: vibes.style.fontFamily, weight: 400 },
  { id: "apple", label: "Homemade Apple", family: apple.style.fontFamily, weight: 400 },
] as const;
