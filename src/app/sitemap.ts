import type { MetadataRoute } from "next";
import { listActiveTopicsForSitemap } from "@/modules/discussion";
import { listActiveNodes } from "@/modules/taxonomy";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getEnv().APP_URL.replace(/\/+$/, "");
  const db = getDb();

  const [nodes, recentTopics] = await Promise.all([
    listActiveNodes(db),
    listActiveTopicsForSitemap(db, 500),
  ]);

  const entries: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}/`,
      changeFrequency: "hourly",
      priority: 1,
    },
    ...nodes.map((node) => ({
      url: `${baseUrl}/n/${encodeURIComponent(node.slug)}`,
      changeFrequency: "hourly" as const,
      priority: 0.8,
    })),
    ...recentTopics.map((topic) => ({
      url: `${baseUrl}/t/${encodeURIComponent(topic.publicId)}`,
      lastModified: topic.updatedAt,
      changeFrequency: "daily" as const,
      priority: 0.7,
    })),
  ];

  return entries;
}
