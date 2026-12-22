import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';

import {
  APIProvider,
  Map,
  Marker,
  Polyline,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';

import api, { errorMessage } from '../services/api';

const AMBULANCE_ID = '59ba72c1-4544-4bc2-a132-73e64c8b213a';

const WARANGAL_CENTER = {
  lat: 17.99226,
  lng: 79.59710,
};

const GOOGLE_MAPS_API_KEY =
  process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || '';

const COLORS = {
  panel: '#13110E',
  line: '#342918',
  gold: '#E7BD70',
  cream: '#F4EDE0',
  muted: '#928777',
  dim: '#625A4D',
  green: '#8ED8AF',
  red: '#FF756C',
};

const DARK_GOLD_MAP_STYLES = [
  { elementType: 'geometry', stylers: [{ color: '#17140F' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#17140F' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#D2C2A5' }] },
  {
    featureType: 'administrative',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#4A3B25' }],
  },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#201A11' }] },
  {
    featureType: 'poi',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#A99777' }],
  },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#3A3328' }] },
  {
    featureType: 'road',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#211C14' }],
  },
  {
    featureType: 'road',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#C0B093' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry',
    stylers: [{ color: '#7E602D' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#4F3B1C' }],
  },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#2A241A' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0D1720' }] },
  {
    featureType: 'water',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#77909A' }],
  },
];

function SetupNotice() {
  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>GOOGLE MAPS SETUP</Text>
      <Text style={styles.title}>Connect the map API key</Text>
      <Text style={styles.subtitle}>
        In eacs-police-app/.env, define EXPO_PUBLIC_GOOGLE_MAPS_API_KEY with your
        Google Maps JavaScript API key, then restart the Expo web server.
      </Text>
      <View style={styles.notice}>
        <Text style={styles.noticeText}>
          Route drawing also requires the Google Maps Routes library to be enabled
          for the Google Cloud project associated with the key. Keep the key out of
          source control and restrict it to the required APIs and local/web referrers.
        </Text>
      </View>
    </View>
  );
}

function MapCameraController({ position, isLive, routeActive }) {
  const map = useMap();

  useEffect(() => {
    if (!map || routeActive) return;

    if (isLive && position) {
      map.setCenter(position);
      map.setZoom(14);
    } else {
      map.setCenter(WARANGAL_CENTER);
      map.setZoom(12);
    }
  }, [map, position?.lat, position?.lng, isLive, routeActive]);

  return null;
}

function LiveDrivingRoute({ origin, destination, onRouteInfo }) {
  const map = useMap();
  const routesLibrary = useMapsLibrary('routes');
  const [routePath, setRoutePath] = useState([]);
  const originRef = useRef(origin);
  const callbackRef = useRef(onRouteInfo);

  useEffect(() => {
    originRef.current = origin;
  }, [origin?.lat, origin?.lng]);

  useEffect(() => {
    callbackRef.current = onRouteInfo;
  }, [onRouteInfo]);

  useEffect(() => {
    let cancelled = false;
    let requestInProgress = false;

    if (!routesLibrary?.Route || !map || !destination) {
      setRoutePath([]);
      callbackRef.current?.(null);
      return undefined;
    }

    const calculateRoute = async () => {
      if (cancelled || requestInProgress) return;

      const currentOrigin = originRef.current;
      const originLat = Number(currentOrigin?.lat);
      const originLng = Number(currentOrigin?.lng);
      const destinationLat = Number(destination.lat);
      const destinationLng = Number(destination.lng);

      if (
        !Number.isFinite(originLat) ||
        !Number.isFinite(originLng) ||
        !Number.isFinite(destinationLat) ||
        !Number.isFinite(destinationLng)
      ) {
        callbackRef.current?.({
          error: 'A valid GPS origin and hospital destination are required.',
          destinationLabel: destination.label || 'Selected hospital',
          emergencyId: destination.emergencyId || null,
        });
        return;
      }

      requestInProgress = true;
      callbackRef.current?.({
        loading: true,
        destinationLabel: destination.label || 'Selected hospital',
        emergencyId: destination.emergencyId || null,
      });

      try {
        const result = await routesLibrary.Route.computeRoutes({
          origin: { lat: originLat, lng: originLng },
          destination: { lat: destinationLat, lng: destinationLng },
          travelMode: 'DRIVING',
          routingPreference: 'TRAFFIC_AWARE',
          fields: ['path', 'distanceMeters', 'durationMillis'],
        });

        if (cancelled) return;

        const route = result.routes?.[0];
        if (!route?.path?.length) {
          throw new Error('Google Maps returned no driving route.');
        }

        setRoutePath(route.path);

        // Fit the complete road route in view, including both ends.
        if (typeof window !== 'undefined' && window.google?.maps?.LatLngBounds) {
          const bounds = new window.google.maps.LatLngBounds();
          route.path.forEach((point) => bounds.extend(point));
          map.fitBounds(bounds, 70);
        }

        callbackRef.current?.({
          loading: false,
          distanceKm:
            route.distanceMeters != null ? route.distanceMeters / 1000 : null,
          etaMinutes:
            route.durationMillis != null ? route.durationMillis / 60000 : null,
          destinationLabel: destination.label || 'Selected hospital',
          emergencyId: destination.emergencyId || null,
          error: null,
        });
      } catch (err) {
        if (!cancelled) {
          setRoutePath([]);
          callbackRef.current?.({
            loading: false,
            error: err?.message || 'Unable to calculate driving route.',
            destinationLabel: destination.label || 'Selected hospital',
            emergencyId: destination.emergencyId || null,
          });
        }
      } finally {
        requestInProgress = false;
      }
    };

    calculateRoute();
    // Refresh the route/ETA once per minute, not every GPS poll.
    const timer = setInterval(calculateRoute, 60000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [routesLibrary, map, destination?.lat, destination?.lng, destination?.label, destination?.emergencyId]);

  if (!routePath.length) return null;

  return (
    <Polyline
      path={routePath}
      strokeColor={COLORS.gold}
      strokeOpacity={0.95}
      strokeWeight={6}
      zIndex={900}
    />
  );
}

function GoogleAmbulanceMapLoaded({ onRouteInfo }) {
  const [ambulance, setAmbulance] = useState(null);
  const [routeDestination, setRouteDestination] = useState(null);
  const [routeInfo, setRouteInfo] = useState(null);
  const [signals, setSignals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [lastPollAt, setLastPollAt] = useState(null);

  const busyRef = useRef(false);
  const mountedRef = useRef(false);
  const publishRouteInfo = useCallback((info) => {
    setRouteInfo(info);
    if (typeof onRouteInfo === 'function') onRouteInfo(info);
  }, [onRouteInfo]);

  const refreshMapData = useCallback(async (manual = false) => {
    if (busyRef.current) return;
    busyRef.current = true;

    if (manual && mountedRef.current) setRefreshing(true);

    try {
      const results = await Promise.allSettled([
        api.get(`/ambulances/${AMBULANCE_ID}/location`, {
          params: { _ts: Date.now() },
          headers: { 'Cache-Control': 'no-cache' },
        }),
        api.get('/signals'),
        api.get('/alerts/my', {
          params: { _ts: Date.now() },
          headers: { 'Cache-Control': 'no-cache' },
        }),
      ]);

      const errors = [];
      const ambulanceResult = results[0];

      if (
        ambulanceResult.status === 'fulfilled' &&
        ambulanceResult.value?.data?.success
      ) {
        if (mountedRef.current) {
          setAmbulance(ambulanceResult.value.data.data || null);
        }
      } else {
        const why = ambulanceResult.status === 'rejected'
          ? errorMessage(ambulanceResult.reason)
          : ambulanceResult.value?.data?.message || 'Ambulance location was not returned.';
        errors.push(`Ambulance: ${why}`);
      }

      const signalsResult = results[1];
      if (
        signalsResult.status === 'fulfilled' &&
        signalsResult.value?.data?.success &&
        Array.isArray(signalsResult.value.data.data)
      ) {
        if (mountedRef.current) setSignals(signalsResult.value.data.data);
      } else {
        const why = signalsResult.status === 'rejected'
          ? errorMessage(signalsResult.reason)
          : signalsResult.value?.data?.message || 'Signal list was not returned.';
        errors.push(`Signals: ${why}`);
      }

      const alertsResult = results[2];
      if (
        alertsResult.status === 'fulfilled' &&
        alertsResult.value?.data?.success &&
        Array.isArray(alertsResult.value.data.data)
      ) {
        const activeAlert = alertsResult.value.data.data.find((alert) =>
          ['sent', 'acknowledged'].includes(String(alert.status || '').toLowerCase()) &&
          alert.emergency_id &&
          (!alert.emergency_status || String(alert.emergency_status).toLowerCase() === 'active')
        );

        if (!activeAlert) {
          if (mountedRef.current) {
            setRouteDestination(null);
            publishRouteInfo(null);
          }
        } else {
          try {
            const response = await api.get(`/emergencies/${activeAlert.emergency_id}`, {
              params: { _ts: Date.now() },
              headers: { 'Cache-Control': 'no-cache' },
            });

            const emergency = response.data?.success ? response.data.data : null;
            const rawLat = emergency?.destination_lat;
            const rawLng = emergency?.destination_lng;
            const lat = Number(rawLat);
            const lng = Number(rawLng);
            const validDestination =
              rawLat != null && rawLat !== '' &&
              rawLng != null && rawLng !== '' &&
              Number.isFinite(lat) && Number.isFinite(lng) &&
              lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 &&
              String(emergency?.status || '').toLowerCase() === 'active';

            if (mountedRef.current && validDestination) {
              setRouteDestination({
                lat,
                lng,
                label: emergency.destination_label || activeAlert.destination_label || 'Emergency hospital',
                emergencyId: activeAlert.emergency_id,
              });
            } else if (mountedRef.current) {
              setRouteDestination(null);
              publishRouteInfo(null);
              errors.push('The active emergency has no valid destination coordinates.');
            }
          } catch (destinationError) {
            errors.push(`Emergency destination: ${errorMessage(destinationError)}`);
          }
        }
      } else {
        const why = alertsResult.status === 'rejected'
          ? errorMessage(alertsResult.reason)
          : alertsResult.value?.data?.message || 'Unable to load active Police alerts.';
        errors.push(`Alerts: ${why}`);
      }

      if (mountedRef.current) {
        setError(errors.join(' · '));
        setLastPollAt(new Date());
      }
    } catch (err) {
      if (mountedRef.current) setError(errorMessage(err));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [publishRouteInfo]);

  useEffect(() => {
    mountedRef.current = true;
    refreshMapData(false);
    const timer = setInterval(() => refreshMapData(false), 5000);

    return () => {
      mountedRef.current = false;
      clearInterval(timer);
    };
  }, [refreshMapData]);

  const rawLat = ambulance?.current_lat;
  const rawLng = ambulance?.current_lng;
  const hasPosition =
    rawLat !== null && rawLat !== undefined && rawLat !== '' &&
    rawLng !== null && rawLng !== undefined && rawLng !== '' &&
    Number.isFinite(Number(rawLat)) && Number.isFinite(Number(rawLng)) &&
    Number(rawLat) >= -90 && Number(rawLat) <= 90 &&
    Number(rawLng) >= -180 && Number(rawLng) <= 180;

  const position = hasPosition
    ? { lat: Number(rawLat), lng: Number(rawLng) }
    : null;

  const lastSeen = ambulance?.last_seen ? new Date(ambulance.last_seen).getTime() : NaN;
  const ageMs = Number.isFinite(lastSeen) ? Date.now() - lastSeen : Infinity;
  const isLive = Boolean(position && ageMs >= -10000 && ageMs <= 30000);
  const positionStatus = !position
    ? 'WAITING FOR GPS'
    : isLive
      ? 'LIVE GPS'
      : 'LAST KNOWN POSITION';

  const safeSignals = useMemo(() => signals.filter((signal) => {
    const lat = Number(signal.lat);
    const lng = Number(signal.lng);
    const city = String(signal.city || '').toLowerCase();
    return signal.lat != null && signal.lng != null &&
      Number.isFinite(lat) && Number.isFinite(lng) &&
      lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 &&
      (!city || city.includes('warangal'));
  }), [signals]);

  const markerIcon = {
    path: 0,
    scale: 6.5,
    fillColor: COLORS.gold,
    fillOpacity: 1,
    strokeColor: '#1D170D',
    strokeWeight: 2,
  };

  const ambulanceIcon = {
    path: 0,
    scale: 10,
    fillColor: isLive ? COLORS.green : COLORS.gold,
    fillOpacity: 1,
    strokeColor: '#171109',
    strokeWeight: 3,
  };

  const routeActive = Boolean(isLive && position && routeDestination);

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>LIVE LOCATION GRID · WARANGAL</Text>
          <Text style={styles.title}>Ambulance tracking</Text>
          <Text style={styles.subtitle}>
            Google Maps · GPS telemetry · registered junction reference points
          </Text>
        </View>

        <View style={[styles.statusPill, isLive ? styles.statusLive : position ? styles.statusStale : styles.statusWaiting]}>
          <View style={[styles.statusDot, { backgroundColor: isLive ? COLORS.green : position ? COLORS.gold : COLORS.muted }]} />
          <Text style={[styles.statusText, { color: isLive ? COLORS.green : position ? COLORS.gold : COLORS.muted }]}>
            {positionStatus}
          </Text>
        </View>
      </View>

      <View style={styles.mapFrame}>
        <Map
          style={{ width: '100%', height: '390px' }}
          defaultCenter={WARANGAL_CENTER}
          defaultZoom={12}
          gestureHandling="greedy"
          mapTypeControl={false}
          streetViewControl={false}
          fullscreenControl
          zoomControl
          styles={DARK_GOLD_MAP_STYLES}
        >
          <MapCameraController position={position} isLive={isLive} routeActive={Boolean(routeActive && routeInfo && !routeInfo.error)} />

          {safeSignals.map((signal) => (
            <Marker
              key={signal.id || signal.junction_name}
              position={{ lat: Number(signal.lat), lng: Number(signal.lng) }}
              title={`${signal.junction_name || 'Traffic junction'} · ${signal.area || signal.city || 'Warangal'}`}
              icon={markerIcon}
            />
          ))}

          {position ? (
            <Marker
              position={position}
              title={`${ambulance?.unit_number || 'AMB-01'} · ${isLive ? 'Recent GPS update' : 'Last known position'}`}
              label={{ text: 'A', color: '#171109', fontWeight: '900', fontSize: '11px' }}
              icon={ambulanceIcon}
              zIndex={1000}
            />
          ) : null}

          {routeDestination ? (
            <Marker
              position={{ lat: routeDestination.lat, lng: routeDestination.lng }}
              title={routeDestination.label}
              label={{ text: 'H', color: '#171109', fontWeight: '900', fontSize: '11px' }}
              icon={{ path: 0, scale: 8, fillColor: '#E7BD70', fillOpacity: 1, strokeColor: '#171109', strokeWeight: 2 }}
              zIndex={950}
            />
          ) : null}

          {routeActive ? (
            <LiveDrivingRoute
              origin={position}
              destination={routeDestination}
              onRouteInfo={publishRouteInfo}
            />
          ) : null}
        </Map>

        {!position ? (
          <View pointerEvents="none" style={styles.mapOverlay}>
            <View style={styles.overlayBadge}>
              <Text style={styles.overlayBadgeText}>GPS NOT RECEIVED</Text>
            </View>
            <Text style={styles.overlayNote}>
              Map centered on Warangal until the Driver app sends a valid GPS fix. No fake ambulance position is displayed.
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: COLORS.gold }]} />
          <Text style={styles.legendLabel}>Warangal junctions ({safeSignals.length})</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: isLive ? COLORS.green : COLORS.muted }]} />
          <Text style={styles.legendLabel}>
            {ambulance?.unit_number || 'AMB-01'} · {isLive ? 'recent GPS' : 'not live'}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.refreshButton}
          onPress={() => refreshMapData(true)}
          disabled={refreshing}
          accessibilityRole="button"
        >
          {refreshing ? (
            <ActivityIndicator size="small" color={COLORS.gold} />
          ) : (
            <Text style={styles.refreshButtonText}>↻ Refresh</Text>
          )}
        </TouchableOpacity>
      </View>

      {routeDestination ? (
        <View style={styles.routePanel}>
          <Text style={styles.eyebrow}>ACTIVE EMERGENCY ROUTE</Text>
          <Text style={styles.routeTitle}>To {routeDestination.label}</Text>
          {!isLive ? (
            <Text style={styles.routeMessage}>Waiting for a fresh ambulance GPS fix before calculating the route.</Text>
          ) : routeInfo?.loading ? (
            <View style={styles.routeLoading}>
              <ActivityIndicator size="small" color={COLORS.gold} />
              <Text style={styles.routeMessage}>Calculating Google Maps driving route…</Text>
            </View>
          ) : routeInfo?.error ? (
            <Text style={styles.errorText}>{routeInfo.error}</Text>
          ) : routeInfo?.etaMinutes != null ? (
            <View style={styles.routeMetrics}>
              <View style={styles.metricCell}>
                <Text style={styles.metricValue}>{routeInfo.distanceKm != null ? `${routeInfo.distanceKm.toFixed(1)} km` : '—'}</Text>
                <Text style={styles.metricLabel}>ROAD DISTANCE</Text>
              </View>
              <View style={styles.metricDivider} />
              <View style={styles.metricCell}>
                <Text style={styles.metricValue}>{Math.max(1, Math.round(routeInfo.etaMinutes))} min</Text>
                <Text style={styles.metricLabel}>ESTIMATED DRIVE</Text>
              </View>
            </View>
          ) : (
            <Text style={styles.routeMessage}>Waiting for Google Maps to return route information.</Text>
          )}
          <Text style={styles.noteText}>
            ETA is a Google Maps driving estimate. Verify GPS and destination accuracy; do not use this prototype as the sole basis for real emergency dispatch.
          </Text>
        </View>
      ) : (
        <View style={styles.routePanel}>
          <Text style={styles.eyebrow}>ROUTE STATUS</Text>
          <Text style={styles.routeTitle}>No active emergency route</Text>
          <Text style={styles.routeMessage}>A driving route and ETA will appear here while an assigned emergency alert is active.</Text>
        </View>
      )}

      <View style={styles.footerRow}>
        <Text style={styles.footerText}>AUTO-REFRESH · EVERY 5 SECONDS</Text>
        <Text style={styles.footerText}>
          {lastPollAt ? `POLLED ${lastPollAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : loading ? 'CONNECTING…' : 'NOT SYNCED'}
        </Text>
      </View>

      {loading && !position ? <ActivityIndicator color={COLORS.gold} style={{ marginTop: 14 }} /> : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      {!error && !loading && safeSignals.length === 0 ? (
        <Text style={styles.noteText}>The backend returned no signal locations for Warangal.</Text>
      ) : null}
      <Text style={styles.noteText}>
        Junction markers use the project's demo/reference coordinates. Confirm their exact real-world positions before operational use.
      </Text>
    </View>
  );
}

export default function GoogleAmbulanceMap({ onRouteInfo }) {
  if (!GOOGLE_MAPS_API_KEY.trim()) return <SetupNotice />;

  return (
    <APIProvider apiKey={GOOGLE_MAPS_API_KEY}>
      <GoogleAmbulanceMapLoaded onRouteInfo={onRouteInfo} />
    </APIProvider>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.panel,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 20,
    padding: 17,
    marginBottom: 26,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 15,
  },
  headerCopy: { flex: 1, minWidth: 220 },
  eyebrow: {
    color: COLORS.gold,
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 1.5,
    marginBottom: 7,
  },
  title: {
    color: COLORS.cream,
    fontSize: 23,
    lineHeight: 28,
    fontWeight: '800',
    fontFamily: 'Georgia, serif',
  },
  subtitle: { color: COLORS.muted, fontSize: 11, lineHeight: 17, marginTop: 6 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: 1,
    borderRadius: 15,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  statusLive: { backgroundColor: 'rgba(142,216,175,.07)', borderColor: 'rgba(142,216,175,.26)' },
  statusStale: { backgroundColor: 'rgba(231,189,112,.07)', borderColor: 'rgba(231,189,112,.26)' },
  statusWaiting: { backgroundColor: 'rgba(146,135,119,.07)', borderColor: 'rgba(146,135,119,.26)' },
  statusDot: { width: 6, height: 6, borderRadius: 4 },
  statusText: { fontSize: 8, fontWeight: '900', letterSpacing: 0.7 },
  mapFrame: {
    position: 'relative',
    borderRadius: 15,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  mapOverlay: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    alignItems: 'center',
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(9,8,6,.9)',
    borderWidth: 1,
    borderColor: '#4A3920',
  },
  overlayBadge: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#5B4424',
    backgroundColor: '#211B11',
  },
  overlayBadgeText: { color: COLORS.gold, fontSize: 8, fontWeight: '900', letterSpacing: 1 },
  overlayNote: { color: COLORS.cream, fontSize: 10, lineHeight: 15, textAlign: 'center', marginTop: 7 },
  legendRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 14, marginTop: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendLabel: { color: COLORS.muted, fontSize: 9, fontWeight: '700' },
  refreshButton: {
    marginLeft: 'auto',
    minHeight: 32,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#211B11',
    borderWidth: 1,
    borderColor: '#5B4424',
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshButtonText: { color: '#F5D99A', fontSize: 9, fontWeight: '900' },
  routePanel: {
    marginTop: 14,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#0F0D0A',
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  routeTitle: { color: COLORS.cream, fontSize: 15, fontWeight: '800', marginBottom: 9 },
  routeMessage: { color: COLORS.muted, fontSize: 11, lineHeight: 17 },
  routeLoading: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  routeMetrics: { flexDirection: 'row', alignItems: 'center', gap: 20, marginTop: 6 },
  metricCell: { flex: 1, gap: 4 },
  metricValue: { color: COLORS.gold, fontSize: 24, fontWeight: '800', fontFamily: 'Georgia, serif' },
  metricLabel: { color: COLORS.dim, fontSize: 8, fontWeight: '900', letterSpacing: 1 },
  metricDivider: { width: 1, height: 38, backgroundColor: COLORS.line },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 7,
    borderTopWidth: 1,
    borderTopColor: '#2B2419',
    paddingTop: 11,
    marginTop: 13,
  },
  footerText: { color: COLORS.dim, fontSize: 8, fontWeight: '900', letterSpacing: 0.8 },
  errorText: { color: COLORS.red, fontSize: 10, lineHeight: 15, marginTop: 10 },
  noteText: { color: COLORS.dim, fontSize: 9, lineHeight: 14, marginTop: 9 },
  notice: {
    marginTop: 14,
    borderRadius: 12,
    padding: 13,
    backgroundColor: '#211B11',
    borderWidth: 1,
    borderColor: '#5B4424',
  },
  noticeText: { color: COLORS.muted, fontSize: 11, lineHeight: 17 },
});
