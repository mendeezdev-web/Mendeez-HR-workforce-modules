import type { MetadataRoute } from "next";

// Lets a phone keep the dashboard as an app on its Home Screen. An iPhone shows pop-ups only for an app added this way.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mendeez",
    short_name: "Mendeez",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [{ src: "/brand/mark.png", sizes: "192x192", type: "image/png" }],
  };
}
