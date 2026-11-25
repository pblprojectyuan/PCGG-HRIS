-- Retain historical position records, but do not offer obsolete titles.
UPDATE positions legacy SET is_active = FALSE, updated_at = NOW()
WHERE legacy.is_active
  AND EXISTS (SELECT 1 FROM plantilla_positions WHERE is_active AND archived_at IS NULL)
  AND NOT EXISTS (
    SELECT 1 FROM plantilla_positions p
    WHERE p.is_active AND p.archived_at IS NULL
      AND upper(btrim(p.position_title)) = upper(btrim(legacy.title))
  );
