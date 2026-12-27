import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MOVANA — Make every move matter",
    short_name: "MOVANA",
    description: "Thoughtful rides, delivery and local food — made for Lagos, Nigeria.",
    start_url: "/",
    display: "standalone",
    background_color: "#fffefa",
    theme_color: "#102b3f",
    icons: [{ src: "/icon.svg", type: "image/svg+xml", sizes: "any" }],
  };
}
