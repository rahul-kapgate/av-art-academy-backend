# Course images

Course images use the authenticated binary endpoint
`PUT /api/v1/admin/courses/:id/images/:kind` (kind: thumbnail or banner).
Create the course draft first. Send the original WebP bytes with
`Content-Type: image/webp`. Do not send image URLs, file IDs or paths in
course create/PATCH payloads. The previous upload-auth route is removed.

- Thumbnail: exactly 1280 × 720 pixels.
- Banner: exactly 1600 × 1000 pixels.
- Static WebP only; maximum 1,000,000 bytes (1 MB) each.
- Server checks actual image format, dimensions, orientation and full decoding.
- Upload saves immediately and keeps other form fields unchanged.
- Existing images remain valid until replaced. Previous files are deliberately
  retained because they may be referenced elsewhere (including another environment).
  Failed/uncertain storage or database operations can leave unreferenced files;
  review logged unique file paths before deleting any asset.

Install dependencies with `npm install` and commit the regenerated lockfile
before deploying (Docker uses npm ci). No database migration is needed.
Run `node --test scripts/test-course-images.mjs` for validation tests.
No real ImageKit uploads are performed by these tests.
