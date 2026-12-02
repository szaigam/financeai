/**
 * Published articles. Empty until the team writes one: no placeholder articles or invented authors. Add an entry with
 * the real author and publication date to publish it; the listing, the article page and the sitemap pick it up.
 */
export interface Article { slug: string; title: string; summary: string; author: string; published: string; body: string[] }
export const ARTICLES: Article[] = [];
