import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/site-url";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: getSiteUrl(),
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${getSiteUrl()}/privacy`,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${getSiteUrl()}/terms`,
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];
}