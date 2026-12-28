import type { Metadata, Viewport } from "next";

/** For the layouts of the app. The browser paints the window in the right theme before the styles arrive. */
export const appViewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#EEF4F3" },
    { media: "(prefers-color-scheme: dark)", color: "#0F2A2E" },
  ],
};

/** Nothing here is for a search engine. */
export const PRIVATE: Metadata = { robots: { index: false, follow: false } };
