{{ config(materialized='view') }}

-- Reference hubs used for dashboard orientation only. Proximity to a hub
-- does not establish a takeoff, landing, origin, or destination.
SELECT * FROM (VALUES
    ('EGLL', 'London Heathrow', 'United Kingdom', 51.4700, -0.4543),
    ('LFPG', 'Paris Charles de Gaulle', 'France', 49.0097, 2.5479),
    ('EDDF', 'Frankfurt Airport', 'Germany', 50.0379, 8.5622),
    ('EHAM', 'Amsterdam Schiphol', 'Netherlands', 52.3105, 4.7683),
    ('EBBR', 'Brussels Airport', 'Belgium', 50.9014, 4.4844),
    ('EDDM', 'Munich Airport', 'Germany', 48.3537, 11.7860),
    ('LSZH', 'Zurich Airport', 'Switzerland', 47.4582, 8.5555)
) AS hubs(ident, name, iso_country, latitude_deg, longitude_deg)
