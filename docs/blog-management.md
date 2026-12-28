# Blog management — phases 1 and 2

Run `npm run db:migrate` once on the intended development DB. Migration
0019 creates blog_categories, blogs and blog_course_assignments. It also
enables RLS and revokes browser/API-role table privileges. Existing tables
are unchanged. No new environment variables or packages are required.

Admin endpoints (Bearer admin token):
- GET/POST /api/v1/admin/blogs/categories
- PATCH/DELETE /api/v1/admin/blogs/categories/:id (delete only unused)
- GET/POST /api/v1/admin/blogs (list supports page, limit, search, category slug, status)
- GET/PATCH /api/v1/admin/blogs/:id
- PUT /api/v1/admin/blogs/:id/cover (raw image/webp body, 1280x720, max 1 MB)
- PUT /api/v1/admin/blogs/:id/courses (replace ordered array, can be empty)
- POST /api/v1/admin/blogs/:id/publish
- POST /api/v1/admin/blogs/:id/archive

Public endpoints (no authentication):
- GET /api/v1/blogs (page, limit, search, category slug)
- GET /api/v1/blogs/categories (only categories with published blogs)
- GET /api/v1/blogs/:slug (article, eligible course cards and up to 3 related articles)

## Example workflow

Create category:
```json
{"name":"MAH AAC CET","description":"Entrance exam preparation"}
```
Create blog (copy category ID):
```json
{
  "categoryId": "CATEGORY_UUID",
  "title": "How to prepare for MAH AAC CET",
  "excerpt": "Build a consistent art practice routine.",
  "contentMarkdown": "## Start with the fundamentals\n\nPractice drawing daily.",
  "coverAlt": "Sketchbook with pencils",
  "seoTitle": "MAH AAC CET Preparation Guide",
  "seoDescription": "Learn how to prepare for the art entrance exam."
}
```
The slug is generated if omitted; an existing slug returns 409. After first
publication the slug is immutable to preserve SEO URLs. Drafts allow unfinished
content. Publish requires content, excerpt, cover image and alt text.
To recommend courses, PUT `{"courseIds":["COURSE_UUID"]}` to the assignments endpoint.
Public detail only includes published, public courses; unpublished/unlisted
courses stay hidden. Archive hides the article from public endpoints; republish
restores the original publishedAt.

Cover URLs and ImageKit IDs are server-managed; clients cannot set them via JSON.
Files are public ImageKit assets, including draft covers, so do not upload private
student material. Previous/replaced images are retained for manual review
(same storage safety convention as course images).

Content is Markdown (up to 30,000 characters; existing global Express JSON
body limit also applies). The next frontend phase must render Markdown with
raw HTML disabled and safe URL handling; never pass content to innerHTML.
SEO fields are optional; use title/excerpt fallbacks when rendering.
No frontend caching or sitemap changes in these phases. Public endpoints
return no-store to avoid serving archived content through an HTTP cache.

### Public SEO availability check (Phase 5)

`HEAD /api/v1/blogs/:slug` returns 200 only for a published article and 404
for a missing, draft or archived article. It has no body, requires no login,
sets `Cache-Control: no-store` and queries only the indexed blog slug/status.
The Next.js website uses it before starting an HTML stream. No migration is
needed.
