SELECT
    id,
    CASE
        WHEN provider = 'unavailable' THEN 'unavailable'
        WHEN last_error IS NOT NULL THEN 'error'
        WHEN last_success IS NULL THEN 'pending'
        ELSE 'ready'
    END AS status,
    datetime(last_success, 'localtime') AS updated_local,
    datetime(next_check, 'localtime') AS next_check_local,
    last_error
FROM sources
ORDER BY id;