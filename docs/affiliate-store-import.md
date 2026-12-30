# Import the old Artistic Vickey art supplies catalogue

The old tables are `public.affiliate_product_categories` and `public.affiliate_products` (legacy migration 20261221_affiliate_products.sql).
Run this **read-only query on the old database**, e.g. through DataGrip. Export the single JSON cell as raw JSON in `legacy-store.json`, not as a CSV or an array containing the cell.

```sql
SELECT jsonb_build_object(
  'categories', coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id)
    FROM public.affiliate_product_categories c), '[]'::jsonb),
  'products', coalesce((SELECT jsonb_agg(to_jsonb(p) || jsonb_build_object('click_count', p.click_count::text) ORDER BY p.id)
    FROM public.affiliate_products p), '[]'::jsonb)
) AS legacy_store;
```

1. Back up the target database. Apply store phases 1 and 2 first, then run `npm run db:migrate`. Ensure `.env` DATABASE_URL points at the intended local development DB. The ImageKit credentials and endpoint already in the backend environment are used.
2. Run `node scripts/import-affiliate-store.mjs --dry-run --source=legacy-store.json`. No DB, network or storage changes.
3. Run `node --env-file=.env scripts/import-affiliate-store.mjs --check --source=legacy-store.json`. No writes. It checks target IDs, slug collisions, matching fields and preserved click totals. If a target product or category was edited, resolve manually; it never overwrites existing rows.
4. Use either:
   - **Local files** (preferred if the old storage is private). Place each image in one directory named by the product UUID, e.g. `b1...jpg` or `b1...webp`. Run `node --env-file=.env scripts/import-affiliate-store.mjs --apply --source=legacy-store.json --images=legacy-store-images`.
   - **Public old images**. Check every `image_url` belongs to the single verified old image origin (scheme + exact hostname only, e.g. the old Supabase storage or old ImageKit endpoint hostname). Run `node --env-file=.env scripts/import-affiliate-store.mjs --apply --source=legacy-store.json --image-origin=https://YOUR_OLD_IMAGE_HOST`. This downloads only the specified image origin without redirects, 5 MiB max per image; it never follows affiliate links. If there are multiple origins, use the local files option.
5. Rerun --check. Verify products, categories, images, publish states and click counts in the new admin and public store.

Import uses original category/product UUIDs and preserves affiliate URL values including query parameters, sort order, active/featured states, historical click counts and timestamps. Old creator IDs are not reliably mapped to new users, so imported created_by is null. New product images are converted to 800x800 WebP with white padding (not cropped) and validated; original files are untouched. Old images are never deleted automatically. The script is resumable; a failure stops further imports. Previously saved rows are skipped on a rerun. A storage upload followed by a database error may leave an unreferenced asset; retain it for manual cleanup rather than risk deleting a committed or cross-environment reference.

Do not run simultaneously in two terminals. Do not run against production until local validation is complete. Click totals are raw outbound clicks, not commissions or sales.
