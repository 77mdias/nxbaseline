import type { Metadata, Viewport } from "next";

/** For the layouts of the app. The browser paints the window in the right theme before the styles arrive. */
export const appViewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#EEF4F3" },
    { media: "(prefers-color-scheme: dark)", color: "#0F2A2E" },
  ],
};

/** `color.night`, the color of the top of every panel, in both themes. */
export const NIGHT = "#0F2A2E";

/** For the panels of an arena, which may be installed: the bar of the device goes with the top of the screen. */
export const panelViewport: Viewport = { colorScheme: "light dark", themeColor: NIGHT };

/** Nothing here is for a search engine. */
export const PRIVATE: Metadata = { robots: { index: false, follow: false } };
