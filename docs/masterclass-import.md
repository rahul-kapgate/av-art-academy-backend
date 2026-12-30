# Legacy masterclasses

Use a private JSON file outside Git. Combine arrays from legacy courses and masterclass_details with a mapping keyed by legacy course ID. Example mapping fragment:

```json
{
  "mapping": {
    "17": {
      "newId": "49792b19-de28-4225-95f3-e6fd4be311f8",
      "instructorName": "Vickey",
      "approvedUsers": {},
      "accessEndAt": null,
      "releaseEnded": false
    }
  }
}
```

Generate a fresh UUID per session with [guid]::NewGuid() and reuse it on all runs. Replace approvedUsers with an object mapping legacy student IDs to verified target student UUIDs. Check approval and access manually before mapping. Use arrays of IDs for students_enrolled and blocked_users. Only mapped, enrolled, unblocked active students are imported. Omitted students are skipped. Use ISO timestamps with offsets, whole INR prices and HTTPS links. The old meeting delay is replaced by immediate access after active enrollment. Null expiry means no expiry.

1. Run node scripts/import-masterclasses.mjs ../private.json --dry-run for source validation only. Review the counts and statuses.
2. Verify DATABASE_URL points at an isolated local database. Back up before writes. Run node scripts/import-masterclasses.mjs ../private.json --apply. This transaction inserts drafts and access-only manual enrollment rows with current timestamps. It creates no payment, order or historical revenue. Existing enrollments are skipped. Existing drafts are not overwritten. Import only selected records and verify the UUID mapping before applying. No automatic updates to legacy blocks after import.
3. Upload fresh thumbnail and banner through Admin, check descriptions, meeting, slides and replay. Publish future sessions in Admin. For completed sessions only, set releaseEnded to true individually after review and run node scripts/import-masterclasses.mjs ../private.json --release-ended. Requires original is_published true, masterclass_status completed, past end time and complete admin content. Published historical detail pages are public. Only authorized students get links. Do not release cancelled or unapproved sessions.
4. Verify with two users, including one without enrollment. Do not use production email or payment credentials while testing.
