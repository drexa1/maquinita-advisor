SELECT
    f.id,
    CASE
        WHEN f.last_error IS NOT NULL THEN 'error'
        WHEN f.last_success IS NULL THEN 'pending'
        ELSE 'ready'
    END AS status,
    count(d.id) AS documents,
    coalesce(sum(d.embedding IS NOT NULL), 0) AS embedded,
    min(d.published) AS earliest,
    max(d.published) AS latest,
    datetime(f.last_success, 'localtime') AS updated_local,
    datetime(f.next_check, 'localtime') AS next_check_local,
    f.last_error
FROM feeds f
LEFT JOIN documents d ON d.feed = f.id
GROUP BY f.id
ORDER BY
    CASE WHEN f.last_error IS NOT NULL THEN 0 ELSE 1 END,
    f.id;
