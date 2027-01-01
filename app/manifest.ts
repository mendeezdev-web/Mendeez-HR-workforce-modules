import type { MetadataRoute } from "next";

// Lets a phone keep the dashboard as an app on its Home Screen: its own icon, no browser bar, and the pages a person
// opens most on a long press of the icon. An iPhone shows pop-ups only for an app added this way.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Mendeez",
    short_name: "Mendeez",
    description: "Mendeez dashboard: your shift, tasks, meetings, pay and alerts.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/brand/mark.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/app-512.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/app-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "My workspace", url: "/my" },
      { name: "Tasks", url: "/tasks" },
      { name: "Meetings", url: "/meetings" },
      { name: "Notifications", url: "/notifications" },
    ],
  };
}
