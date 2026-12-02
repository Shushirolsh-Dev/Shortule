import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Shortule",
    short_name: "Shortule",
    description: "Scan. Connect. Send.",
    start_url: "/",
    display: "standalone",
    background_color: "#080b16",
    theme_color: "#080b16",
    orientation: "portrait",
    icons: []
  };
}