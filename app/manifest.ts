import type { MetadataRoute } from "next";

// Install metadata for phones. Icons are made from the AliOS face (public/logo).
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "AliOS",
    short_name: "AliOS",
    description: "Leads, clients and work in one place.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0f0e1a",
    // The same as the dark splash; pages set the live status bar colour (app/layout.tsx).
    theme_color: "#0f0e1a",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Long-press the home screen icon.
    shortcuts: [
      { name: "Today", url: "/today", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Follow-ups", url: "/today#followups", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "New lead", url: "/leads/new", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Projects", url: "/projects", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
