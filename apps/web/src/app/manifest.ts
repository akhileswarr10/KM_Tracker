import type { MetadataRoute } from "next";
import { colors } from "@vkm/tokens";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Vehicle KM Logbook",
    short_name: "VKM",
    description: "Odometer logbook for drivers and fleet administrators.",
    start_url: "/driver",
    scope: "/",
    display: "standalone",
    background_color: colors.chalk,
    theme_color: colors.signboard,
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512-maskable.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
