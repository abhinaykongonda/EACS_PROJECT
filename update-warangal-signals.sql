BEGIN;

UPDATE traffic_signals AS t
SET
    junction_name = v.new_name,
    area = v.new_area,
    city = 'Warangal',
    lat = v.new_lat,
    lng = v.new_lng
FROM (
    VALUES
    (
        'Ameerpet Junction',
        'KUC Cross Junction',
        'Nayeem Nagar, Hanamkonda',
        18.01990, 79.55061
    ),
    (
        'Banjara Hills Road No 1',
        'Hanamkonda Chowrastha',
        'Hanamkonda',
        18.00535, 79.57077
    ),
    (
        'Begumpet Junction',
        'Alankar Junction',
        'Alankar, Hanamkonda',
        18.0033658, 79.5791247
    ),
    (
        'Gachibowli Junction',
        'Mulugu Road X Road',
        'Vidya Nagar, Hanamkonda',
        18.0000104, 79.5847115
    ),
    (
        'Jubilee Hills Checkpost',
        'Kazipet Junction',
        'Kazipet',
        17.97430, 79.51150
    ),
    (
        'KPHB Junction',
        'Fatima Nagar Circle',
        'Fatima Nagar, Hanamkonda',
        17.98591, 79.52529
    ),
    (
        'Punjagutta Junction',
        'Adalath Junction',
        'Subedari, Hanamkonda',
        17.9977731, 79.5543688
    ),
    (
        'Secunderabad Clock Tower',
        'Ambedkar Statue Junction',
        'Ambedkar Statue, Hanamkonda',
        18.00736, 79.55835
    ),
    (
        'Somajiguda Junction',
        'MGM Circle',
        'Mattewada, Warangal',
        17.9929337, 79.5919035
    ),
    (
        'Tank Bund Junction',
        'Pochamma Maidan Junction',
        'Sherpura, Warangal',
        17.9880892, 79.6008215
    ),
    (
        'Test Junction',
        'Warangal Chowrastha',
        'Girmajipet, Warangal',
        17.9778571, 79.5961264
    )
) AS v(old_name, new_name, new_area, new_lat, new_lng)
WHERE t.junction_name = v.old_name;

DO $$
DECLARE
    updated_count integer;
BEGIN
    SELECT COUNT(*)
    INTO updated_count
    FROM traffic_signals
    WHERE city = 'Warangal'
      AND junction_name IN (
        'KUC Cross Junction',
        'Hanamkonda Chowrastha',
        'Alankar Junction',
        'Mulugu Road X Road',
        'Kazipet Junction',
        'Fatima Nagar Circle',
        'Adalath Junction',
        'Ambedkar Statue Junction',
        'MGM Circle',
        'Pochamma Maidan Junction',
        'Warangal Chowrastha'
      );

    IF updated_count <> 11 THEN
        RAISE EXCEPTION
            'Expected 11 updated records; found %',
            updated_count;
    END IF;
END $$;

-- Preview the proposed changes while the transaction is open.
SELECT junction_name, area, city, lat, lng
FROM traffic_signals
ORDER BY junction_name;

-- Do not save changes yet.
COMMIT;