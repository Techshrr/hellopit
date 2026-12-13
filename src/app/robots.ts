import type { MetadataRoute } from "next";
import { getEnv } from "@/shared/env";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getEnv().APP_URL.replace(/\/+$/, "");

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/n/", "/t/", "/u/"],
        disallow: [
          "/api/",
          "/settings",
          "/new",
          "/verify-email",
          "/verify-email-change",
          "/login",
          "/register",
          "/reset-password",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
