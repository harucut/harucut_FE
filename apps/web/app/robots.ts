import type { MetadataRoute } from "next";
import { SITE_ORIGIN } from "@/constants/company";
import { PROTECTED_PATHS } from "@/lib/protectedPaths";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [...PROTECTED_PATHS, "/api/", "/oauth2/"],
    },
    sitemap: `${SITE_ORIGIN}/sitemap.xml`,
  };
}
