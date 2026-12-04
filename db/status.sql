SELECT
    s.id,
    s.region,
    s.frequency AS released,
    CASE
        WHEN provider = 'unavailable' THEN 'unavailable'
        WHEN last_error IS NOT NULL THEN 'error'
        WHEN last_success IS NULL THEN 'pending'
        ELSE 'ready'
    END AS status,
    s.category,
    count(o.value) AS observations,
    min(o.date) AS earliest_date,
    max(o.date) AS latest_date,
    coalesce(v.versions, 0) AS versions,
    v.first_vintage,
    v.last_vintage,
    datetime(last_success, 'localtime') AS updated_local,
    datetime(next_check, 'localtime') AS next_check_local,
    last_error
FROM sources s
LEFT JOIN observations o ON o.source_id = s.id AND o.value IS NOT NULL
LEFT JOIN (
    SELECT source_id, count(*) AS versions, min(vintage_date) AS first_vintage, max(vintage_date) AS last_vintage
    FROM vintages
    WHERE origin <> 'snapshot'
    GROUP BY source_id
) v ON v.source_id = s.id
GROUP BY s.id
ORDER BY
    CASE released WHEN 'quarterly' THEN 1 WHEN 'monthly' THEN 2 WHEN 'daily' THEN 3 END,
    s.category,
    CASE s.region WHEN 'US' THEN 1 WHEN 'EU' THEN 2 WHEN 'GLOBAL' THEN 3 END,
    s.id;