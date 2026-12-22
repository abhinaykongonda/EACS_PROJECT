/**
 * Generates an SQL expression for Haversine distance in kilometers.
 * Clamps input between -1.0 and 1.0 to prevent domain errors on acos() for identical or near points.
 * Explicitly casts all values to ::float8 for PostgreSQL type safety.
 */
function haversineSQL(latParam, lngParam, latCol = 'ts.lat', lngCol = 'ts.lng') {
  return `(6371 * acos(LEAST(1.0, GREATEST(-1.0, cos(radians((${latParam})::float8)) * cos(radians((${latCol})::float8)) * cos(radians((${lngCol})::float8) - radians((${lngParam})::float8)) + sin(radians((${latParam})::float8)) * sin(radians((${latCol})::float8))))))`;
}

/**
 * Standard Haversine distance calculation in JavaScript (in kilometers).
 */
function haversineDistance(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth radius in km
  const p1 = (parseFloat(lat1) * Math.PI) / 180;
  const p2 = (parseFloat(lat2) * Math.PI) / 180;
  const deltaP = ((parseFloat(lat2) - parseFloat(lat1)) * Math.PI) / 180;
  const deltaL = ((parseFloat(lon2) - parseFloat(lon1)) * Math.PI) / 180;

  const a =
    Math.sin(deltaP / 2) * Math.sin(deltaP / 2) +
    Math.cos(p1) * Math.cos(p2) * Math.sin(deltaL / 2) * Math.sin(deltaL / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

module.exports = {
  haversineSQL,
  haversineDistance,
};
