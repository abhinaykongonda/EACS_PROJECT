import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Modal,
  TextInput,
  ActivityIndicator,
  Platform,
} from 'react-native';
import * as Location from 'expo-location';
import { useAuth } from '../context/AuthContext';
import {
  triggerSOS,
  notifyNextSignal,
  completeEmergency,
  updateLocation,
  getEmergency,
  errorMessage,
} from '../services/api';
import { notify, confirmAction } from '../utils/notify';

const COLORS = {
  bg: '#090806',
  card: '#13110E',
  red: '#FF756C',
  blue: '#92BDF2',
  green: '#8ED8AF',
  amber: '#E7BD70',
  purple: '#D5AE5E',
  muted: '#928777',
  text: '#F4EDE0',
};

const FIXED_AMBULANCE_ID = '59ba72c1-4544-4bc2-a132-73e64c8b213a';

// Warangal / Hanamkonda destinations. Coordinates are sourced from public map listings
// and should be checked against the live map before any real-world emergency use.
const HOSPITALS = [
  {
    name: 'MGM Government Hospital', city: 'Warangal', area: 'MGM Circle, Sherpura',
    type: 'Government tertiary-care hospital', lat: 17.9898970, lng: 79.5931904,
  },
  {
    name: 'Medicover Hospitals', city: 'Warangal', area: 'Hunter Road, Shyampet, Hanamkonda',
    type: 'Multispeciality hospital', lat: 17.9836321, lng: 79.5778649,
  },
  {
    name: 'Apollo Reach NSR Hospital', city: 'Warangal', area: 'Kothapet X Roads, Arepally',
    type: 'Multispeciality hospital', lat: 18.0272575, lng: 79.6179250,
  },
  {
    name: 'Ajara Hospitals', city: 'Warangal', area: 'Mulugu Road, Vidya Nagar',
    type: 'Multispeciality hospital', lat: 18.0043737, lng: 79.5835662,
  },
  {
    name: 'Rohini Super Speciality Hospital', city: 'Warangal', area: 'Subedari, Hanamkonda',
    type: 'Super speciality hospital', lat: 17.9952865, lng: 79.5462261,
  },
  {
    name: 'CKM Hospital', city: 'Warangal', area: 'Girmajipet, Warangal',
    type: 'Government hospital', lat: 17.9688766, lng: 79.5940883,
  },
];

// Predefined demo signal queues. Names must match traffic_signals.junction_name in seed.js.
// Route order is a project-demo sequence, not a verified navigation route for real emergencies.
const DEMO_CORRIDORS = {
  'MGM Government Hospital': ['KUC Cross Junction', 'Mulugu Road X Road', 'MGM Circle'],
  'Medicover Hospitals': ['MGM Circle', 'Mulugu Road X Road', 'Alankar Junction', 'Adalath Junction'],
  'Apollo Reach NSR Hospital': ['KUC Cross Junction', 'Ambedkar Statue Junction', 'Pochamma Maidan Junction'],
  'Ajara Hospitals': ['MGM Circle', 'Mulugu Road X Road', 'Alankar Junction'],
  'Rohini Super Speciality Hospital': ['MGM Circle', 'Alankar Junction', 'Hanamkonda Chowrastha', 'KUC Cross Junction'],
  'CKM Hospital': ['Pochamma Maidan Junction', 'MGM Circle', 'Warangal Chowrastha'],
};
const DEFAULT_DEMO_CORRIDOR = ['KUC Cross Junction', 'Mulugu Road X Road', 'MGM Circle'];

// Premium black-and-gold EACS driver console; existing GPS/API flows are retained.
export default function HomeScreen() {
  const { user, logout } = useAuth();

  // GPS state
  const [coords, setCoords] = useState(null);
  const [gpsStatus, setGpsStatus] = useState('Initializing GPS module...');

  // Modal & Search state
  const [showHospitals, setShowHospitals] = useState(false);
  const [search, setSearch] = useState('');
  const [customHospital, setCustomHospital] = useState({ name: '', lat: '', lng: '' });

  // Emergency session state
  const [emergency, setEmergency] = useState(null);
  const [aiRoute, setAiRoute] = useState(null);
  const [corridorAlerts, setCorridorAlerts] = useState([]);
  const [corridorPlan, setCorridorPlan] = useState([]);
  const [notifyingSignal, setNotifyingSignal] = useState(false);
  const [loadingSOS, setLoadingSOS] = useState(false);
  const [liveUpdates, setLiveUpdates] = useState([]);

  // Active polling refs
  const pollingTimerRef = useRef(null);
  const isBusyRef = useRef(false);
  const prevAlertStatusMapRef = useRef(new Map());
  const latestCoordsRef = useRef(null);

  const addLiveUpdate = (message) => {
    const timeStr = new Date().toLocaleTimeString();
    setLiveUpdates((prev) => [{ text: message, time: timeStr, id: Date.now() + Math.random() }, ...prev].slice(0, 30));
  };

  // Request GPS coordinates on mount
  // Request GPS and continuously send real coordinates to backend
// Request GPS and periodically upload fresh location fixes
useEffect(() => {
  let watcherSubscription = null;
  let uploadTimer = null;
  let cancelled = false;
  let uploadBusy = false;

  async function refreshAndUploadLocation() {
    if (cancelled || uploadBusy) return;

    uploadBusy = true;

    try {
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      if (cancelled) return;

      const freshCoords = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      };

      latestCoordsRef.current = {
        ...freshCoords,
        updatedAt: Date.now(),
      };

      setCoords(freshCoords);

      await updateLocation(FIXED_AMBULANCE_ID, {
        lat: freshCoords.lat,
        lng: freshCoords.lng,
      });

      if (!cancelled) {
        setGpsStatus(
          'GPS synchronized — uploading location'
        );
      }
    } catch (err) {
      console.warn(
        'GPS refresh/upload failed:',
        err?.message || err
      );

      if (!cancelled) {
        setGpsStatus(
          'GPS refresh failed — waiting for the next fix'
        );
      }
    } finally {
      uploadBusy = false;
    }
  }

  async function initGps() {
    try {
      const { status } =
        await Location.requestForegroundPermissionsAsync();

      if (cancelled) return;

      if (status !== 'granted') {
        latestCoordsRef.current = null;
        setCoords(null);
        setGpsStatus(
          'Location permission denied. Please enable location access.'
        );
        return;
      }

      setGpsStatus('GPS active — acquiring position');

      // Send the first real location fix.
      await refreshAndUploadLocation();

      if (cancelled) return;

      // Keep the coordinates updated when the device moves.
      watcherSubscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          distanceInterval: 5,
          timeInterval: 3000,
        },
        (location) => {
          if (cancelled) return;

          const freshCoords = {
            lat: location.coords.latitude,
            lng: location.coords.longitude,
          };

          latestCoordsRef.current = {
            ...freshCoords,
            updatedAt: Date.now(),
          };

          setCoords(freshCoords);
        },
        (reason) => {
          if (!cancelled) {
            console.warn('GPS watcher error:', reason);
          }
        }
      );

      if (cancelled) {
        watcherSubscription?.remove();
        return;
      }

      // Refresh and upload a real location fix every 5 seconds.
      uploadTimer = setInterval(() => {
        refreshAndUploadLocation();
      }, 5000);
    } catch (err) {
      if (!cancelled) {
        setGpsStatus(
          `GPS error: ${err?.message || 'Unable to retrieve coordinates'}`
        );
      }
    }
  }

  initGps();

  return () => {
    cancelled = true;

    if (uploadTimer) {
      clearInterval(uploadTimer);
    }

    if (
      watcherSubscription &&
      typeof watcherSubscription.remove === 'function'
    ) {
      watcherSubscription.remove();
    }
  };
}, []);

  // Polling loop every 3 seconds while active
  const startCorridorPolling = (emergencyId) => {
    if (pollingTimerRef.current) {
      clearInterval(pollingTimerRef.current);
    }
    prevAlertStatusMapRef.current.clear();

    pollingTimerRef.current = setInterval(async () => {
      // Ignore overlapping ticks with busy flag
      if (isBusyRef.current) return;
      isBusyRef.current = true;

      try {
        // 1. Send GPS to updateLocation
        const currentLat = coords?.lat || 17.99226;
        const currentLng = coords?.lng || 79.59710;
        await updateLocation(FIXED_AMBULANCE_ID, {
          lat: currentLat,
          lng: currentLng,
          emergency_id: emergencyId,
        });

        // 2. Call getEmergency(id) to refresh corridor
        const emRes = await getEmergency(emergencyId);
        if (emRes?.success && emRes.data) {
          const freshAlerts = Array.isArray(emRes.data.alerts) ? emRes.data.alerts : [];
          setCorridorAlerts(freshAlerts);

          // 3. Detect and notify status transitions
          freshAlerts.forEach((alert) => {
            const alertKey = alert.alert_id || alert.signal_name;
            const previousStatus = prevAlertStatusMapRef.current.get(alertKey);

            if (previousStatus && previousStatus !== alert.status) {
              if (alert.status === 'acknowledged') {
                addLiveUpdate(`[Corridor] Signal '${alert.signal_name}' acknowledged by traffic police.`);
              } else if (alert.status === 'cleared') {
                addLiveUpdate(`[Green Corridor] Signal '${alert.signal_name}' marked CLEARED. Priority lane open!`);
              }
            }
            prevAlertStatusMapRef.current.set(alertKey, alert.status);
          });
        }
      } catch (pollErr) {
        // Silent catch for background polling telemetry
      } finally {
        isBusyRef.current = false;
      }
    }, 3000);
  };

  const stopCorridorPolling = () => {
    if (pollingTimerRef.current) {
      clearInterval(pollingTimerRef.current);
      pollingTimerRef.current = null;
    }
  };

  // Trigger SOS button action
  const handleSOSPress = () => {
    setSearch('');
    setShowHospitals(true);
  };

  const handleSelectHospital = async (hospital) => {
    setShowHospitals(false);
    setLoadingSOS(true);
    setCorridorPlan(DEMO_CORRIDORS[hospital.name] || DEFAULT_DEMO_CORRIDOR);
    setCorridorAlerts([]);

    const originLat = coords?.lat || 17.99226;
    const originLng = coords?.lng || 79.59710;

    addLiveUpdate(`Starting SOS and AI route calculation for ${hospital.name}.`);

    try {
      const response = await triggerSOS({
        ambulance_id: FIXED_AMBULANCE_ID,
        origin_lat: originLat,
        origin_lng: originLng,
        origin_label: 'Current Ambulance GPS',
        destination_lat: hospital.lat,
        destination_lng: hospital.lng,
        destination_label: hospital.name,
      });

      if (response?.success) {
        const em = response.data?.emergency;
        const ai = response.data?.ai_route || em?.selected_route || null;

        setEmergency(em);
        setAiRoute(ai);

        addLiveUpdate(`Emergency route active toward ${hospital.name}. Notify each queued signal manually, one at a time.`);
        if (ai) {
          addLiveUpdate(`AI recommended: ${ai.route_label} (ETA ${ai.eta_minutes}m, Confidence ${ai.ai_confidence}%).`);
        }

        // Start 3-second telemetry streaming & corridor updates
        startCorridorPolling(em.id);
      } else {
        notify('SOS Request Failed', response?.message || 'Server did not activate emergency');
      }
    } catch (err) {
      notify('SOS Activation Error', errorMessage(err));
      addLiveUpdate(`SOS error: ${errorMessage(err)}`);
    } finally {
      setLoadingSOS(false);
    }
  };


  const handleNotifyNextSignal = async () => {
    if (!emergency?.id || !nextCorridorSignal || activeCorridorAlert || notifyingSignal) return;

    setNotifyingSignal(true);
    try {
      const response = await notifyNextSignal(emergency.id, nextCorridorSignal);
      if (response?.success) {
        addLiveUpdate(`[Manual Dispatch] Alert sent to ${nextCorridorSignal}. Wait for PC-RAVI to acknowledge and clear it.`);
        const fresh = await getEmergency(emergency.id);
        if (fresh?.success && fresh.data) {
          setCorridorAlerts(Array.isArray(fresh.data.alerts) ? fresh.data.alerts : []);
        }
      } else {
        notify('Signal Dispatch Failed', response?.message || 'The signal alert was not sent.');
      }
    } catch (err) {
      notify('Signal Dispatch Error', errorMessage(err));
      addLiveUpdate(`[Manual Dispatch] ${errorMessage(err)}`);
    } finally {
      setNotifyingSignal(false);
    }
  };

  const handleCustomHospital = () => {
    const lat = parseFloat(customHospital.lat);
    const lng = parseFloat(customHospital.lng);

    if (!customHospital.name.trim() || Number.isNaN(lat) || Number.isNaN(lng)) {
      notify('Invalid Coordinates', 'Please enter a valid destination name, latitude, and longitude.');
      return;
    }

    handleSelectHospital({
      name: customHospital.name.trim(),
      lat,
      lng,
      city: 'Custom Target',
    });
  };

  const handleEndEmergency = () => {
    if (!emergency?.id) return;

    confirmAction(
      'End Emergency Run',
      'Confirm ambulance arrival? This will release the signal corridor and restore standard traffic light timings.',
      async () => {
        try {
          const res = await completeEmergency(emergency.id);
          stopCorridorPolling();

          const totalMins = res.data?.total_time_mins != null ? `${res.data.total_time_mins} mins` : 'Completed';
          addLiveUpdate(`Corridor cleared. Emergency ended. Total run time: ${totalMins}.`);

          setEmergency(null);
          setAiRoute(null);
          setCorridorAlerts([]);
          setCorridorPlan([]);
          notify('Emergency Completed', 'Corridor successfully released. Ambulance returned to standby status.');
        } catch (err) {
          notify('Error Ending Emergency', errorMessage(err));
        }
      }
    );
  };

  const activeCorridorAlert = corridorAlerts.find((a) => a.status === 'sent' || a.status === 'acknowledged');
  const nextCorridorSignal = corridorPlan.find((name) => !corridorAlerts.some((a) => a.signal_name === name));

  const filteredHospitals = HOSPITALS.filter((h) => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      h.name.toLowerCase().includes(q) ||
      h.city.toLowerCase().includes(q) ||
      h.area.toLowerCase().includes(q) ||
      h.type.toLowerCase().includes(q)
    );
  });

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerBrand}>
          <Text style={styles.headerEyebrow}>EACS  /  FIELD OPERATIONS</Text>
          <Text style={styles.headerTitle}>Driver Console</Text>
          <Text style={styles.headerSub}>
            {user?.name || 'Driver Raju'}  ·  Unit AMB-01 ({user?.badge_id || 'AMB-01'})
          </Text>
        </View>
        <TouchableOpacity style={styles.logoutBtn} onPress={logout}>
          <Text style={styles.logoutText}>Sign Out</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Warangal response-zone banner */}
        <View style={styles.welcomeCard}>
          <View style={styles.welcomeCopy}>
            <Text style={styles.welcomeEyebrow}>WARANGAL • TELANGANA</Text>
            <Text style={styles.welcomeTitle}>Ambulance Mission Control</Text>
            <Text style={styles.welcomeSub}>GPS tracking · AI routing · Green corridor coordination</Text>
          </View>
          <View style={styles.unitBadge}>
            <Text style={styles.unitBadgeTop}>EACS</Text>
            <Text style={styles.unitBadgeBottom}>UNIT 01</Text>
          </View>
        </View>

        {/* GPS Telemetry Card */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardTitle}>LIVE VEHICLE GPS</Text>
            <View style={styles.liveIndicator}>
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>{coords ? 'LOCATION FIX' : 'GPS STATUS'}</Text>
            </View>
          </View>
          <Text style={styles.cardText}>{gpsStatus}</Text>
          {coords ? (
            <Text style={styles.coordsText}>
              Lat: {coords.lat.toFixed(5)}  |  Lng: {coords.lng.toFixed(5)}
            </Text>
          ) : (
            <Text style={styles.muted}>Searching for GPS satellite fix...</Text>
          )}
        </View>

        {/* (a) Purple AI ROUTE OPTIMIZATION Card */}
        {aiRoute ? (
          <View style={[styles.card, styles.aiCard]}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.aiCardTitle}>⚡ AI ROUTE OPTIMIZATION</Text>
              <Text style={styles.aiBadge}>AI RECOMMENDED</Text>
            </View>
            <Text style={styles.aiRouteLabel}>{aiRoute.route_label}</Text>
            <Text style={styles.aiViaText}>Corridor: {aiRoute.via_label || 'Direct arterial corridor'}</Text>

            <View style={styles.aiStatsRow}>
              <View style={styles.aiStatItem}>
                <Text style={styles.aiStatVal}>{aiRoute.ai_confidence}%</Text>
                <Text style={styles.aiStatLbl}>AI CONFIDENCE</Text>
              </View>
              <View style={styles.aiStatItem}>
                <Text style={styles.aiStatVal}>{aiRoute.eta_minutes} min</Text>
                <Text style={styles.aiStatLbl}>ESTIMATED ETA</Text>
              </View>
              <View style={styles.aiStatItem}>
                <Text style={styles.aiStatVal}>{aiRoute.distance_km} km</Text>
                <Text style={styles.aiStatLbl}>DISTANCE</Text>
              </View>
              <View style={styles.aiStatItem}>
                <Text style={styles.aiStatVal}>{aiRoute.traffic_level}</Text>
                <Text style={styles.aiStatLbl}>TRAFFIC FLOW</Text>
              </View>
            </View>
          </View>
        ) : null}

        {/* (b) Red EMERGENCY ACTIVE Card */}
        {emergency ? (
          <View style={[styles.card, styles.activeEmergencyCard]}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.emergencyCardTitle}>🚨 EMERGENCY CORRIDOR ACTIVE</Text>
              <View style={styles.activePill}>
                <Text style={styles.activePillText}>IN PROGRESS</Text>
              </View>
            </View>
            <Text style={styles.destinationText}>
              Destination: <Text style={styles.boldWhite}>{emergency.destination_label || 'Hospital'}</Text>
            </Text>
            <Text style={styles.etaRow}>
              ETA: <Text style={styles.boldRed}>{aiRoute?.eta_minutes || 5.0} mins</Text>  •  Distance: <Text style={styles.boldRed}>{aiRoute?.distance_km || 4.2} km</Text>
            </Text>
          </View>
        ) : null}

        {/* (c) SIGNAL CORRIDOR Card */}
        {emergency ? (
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardTitle}>MANUAL SIGNAL DISPATCH QUEUE</Text>
              <Text style={styles.signalsCount}>
                {corridorAlerts.filter((a) => a.status === 'cleared').length} / {corridorPlan.length} Cleared
              </Text>
            </View>

            {corridorPlan.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={[styles.muted, { marginTop: 8 }]}>No demo signal queue configured.</Text>
              </View>
            ) : (
              corridorPlan.map((signalName, idx) => {
                const al = corridorAlerts.find((a) => a.signal_name === signalName);
                let dotColor = COLORS.muted;
                let statusText = 'Waiting';
                if (al?.status === 'sent') {
                  dotColor = COLORS.amber;
                  statusText = 'Alert Sent';
                } else if (al?.status === 'acknowledged') {
                  dotColor = COLORS.blue;
                  statusText = 'Officer Acknowledged';
                } else if (al?.status === 'cleared') {
                  dotColor = COLORS.green;
                  statusText = 'Lane Cleared';
                } else if (!activeCorridorAlert && signalName === nextCorridorSignal) {
                  dotColor = COLORS.amber;
                  statusText = 'Next Signal';
                }

                return (
                  <View key={`${signalName}-${idx}`} style={styles.signalRow}>
                    <View style={[styles.statusDot, { backgroundColor: dotColor }]} />
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={styles.signalName}>{`${idx + 1}. ${signalName}`}</Text>
                      <Text style={styles.signalCop}>
                        Officer: {al?.cop_name || 'PC-RAVI (demo officer)'}{al?.eta_minutes != null ? ` • ETA ${al.eta_minutes}m` : ''}
                      </Text>
                    </View>
                    <View style={[styles.statusBadge, { borderColor: dotColor }]}>
                      <Text style={[styles.statusBadgeText, { color: dotColor }]}>{statusText}</Text>
                    </View>
                  </View>
                );
              })
            )}

            <TouchableOpacity
              style={[styles.notifyNextButton, ((notifyingSignal || activeCorridorAlert || !nextCorridorSignal) && styles.buttonDisabled)]}
              onPress={handleNotifyNextSignal}
              disabled={notifyingSignal || !!activeCorridorAlert || !nextCorridorSignal}
              accessibilityRole="button"
            >
              {notifyingSignal ? (
                <ActivityIndicator color="#090806" size="small" />
              ) : (
                <Text style={styles.notifyNextButtonText}>
                  {activeCorridorAlert
                    ? 'WAIT FOR CURRENT SIGNAL CLEARANCE'
                    : nextCorridorSignal
                      ? `NOTIFY NEXT SIGNAL · ${nextCorridorSignal}`
                      : 'ALL DEMO SIGNALS NOTIFIED'}
                </Text>
              )}
            </TouchableOpacity>
            <Text style={[styles.muted, { marginTop: 8 }]}>Only one alert is active at a time. The next button unlocks after the police officer clears the current lane.</Text>
          </View>
        ) : null}

        {/* (d) LIVE UPDATES Feed */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>LIVE CORRIDOR TELEMETRY FEED</Text>
          {liveUpdates.length === 0 ? (
            <Text style={styles.muted}>Awaiting dispatch commands. Standing by.</Text>
          ) : (
            liveUpdates.map((u) => (
              <View key={u.id} style={styles.updateRow}>
                <Text style={styles.updateTime}>[{u.time}]</Text>
                <Text style={styles.updateMsg}>{u.text}</Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Floating Action SOS / END Footer */}
      <View style={styles.footer}>
        {!emergency ? (
          <TouchableOpacity
            style={[styles.sosButton, loadingSOS && styles.buttonDisabled]}
            onPress={handleSOSPress}
            disabled={loadingSOS}
          >
            {loadingSOS ? (
              <ActivityIndicator color="#FFFFFF" size="large" />
            ) : (
              <Text style={styles.sosButtonText}>TRIGGER SOS</Text>
            )}
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={styles.endButton} onPress={handleEndEmergency}>
            <Text style={styles.endButtonText}>END EMERGENCY RUN</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Hospital Selector Overlay */}
      <Modal visible={showHospitals} transparent animationType="slide" onRequestClose={() => setShowHospitals(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Choose a Warangal Hospital</Text>
            <Text style={styles.modalSub}>Select a destination for the emergency route and signal-corridor request.</Text>

            <TextInput
              style={styles.searchInput}
              placeholder="Search Warangal hospitals..."
              placeholderTextColor={COLORS.muted}
              value={search}
              onChangeText={setSearch}
            />

            <ScrollView style={styles.hospitalList}>
              {filteredHospitals.length === 0 ? (
                <Text style={styles.noHospitals}>No hospitals match that search. Try another name.</Text>
              ) : filteredHospitals.map((h) => (
                <TouchableOpacity
                  key={h.name}
                  style={styles.hospitalItem}
                  onPress={() => handleSelectHospital(h)}
                  accessibilityRole="button"
                  accessibilityLabel={`Select ${h.name}`}
                >
                  <View style={styles.hospitalItemCopy}>
                    <Text style={styles.hospitalName}>{h.name}</Text>
                    <Text style={styles.hospitalCity}>{h.area}</Text>
                    <Text style={styles.hospitalType}>{h.type}</Text>
                  </View>
                  <Text style={styles.hospitalArrow}>›</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <View style={styles.customDivider}>
              <Text style={styles.customDividerText}>Or Enter Custom Coordinates</Text>
            </View>

            <TextInput
              style={styles.searchInput}
              placeholder="Hospital / Clinic Name"
              placeholderTextColor={COLORS.muted}
              value={customHospital.name}
              onChangeText={(v) => setCustomHospital((p) => ({ ...p, name: v }))}
            />

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                style={[styles.searchInput, { flex: 1 }]}
                placeholder="Latitude (e.g. 17.9899)"
                placeholderTextColor={COLORS.muted}
                keyboardType="numeric"
                value={customHospital.lat}
                onChangeText={(v) => setCustomHospital((p) => ({ ...p, lat: v }))}
              />
              <TextInput
                style={[styles.searchInput, { flex: 1 }]}
                placeholder="Longitude (e.g. 79.5932)"
                placeholderTextColor={COLORS.muted}
                keyboardType="numeric"
                value={customHospital.lng}
                onChangeText={(v) => setCustomHospital((p) => ({ ...p, lng: v }))}
              />
            </View>

            <TouchableOpacity style={styles.customHospitalBtn} onPress={handleCustomHospital}>
              <Text style={styles.customHospitalBtnText}>Route to Custom Location</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.cancelBtn} onPress={() => setShowHospitals(false)}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  header: {
    paddingHorizontal: 22,
    paddingTop: Platform.OS === 'web' ? 18 : 48,
    paddingBottom: 17,
    backgroundColor: '#0D0B08',
    borderBottomWidth: 1,
    borderBottomColor: '#342918',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerBrand: { flex: 1, paddingRight: 12 },
  headerEyebrow: { color: '#E7BD70', fontSize: 9, fontWeight: '900', letterSpacing: 1.8, marginBottom: 4 },
  headerTitle: { color: '#F5D99A', fontSize: 23, fontWeight: '800', letterSpacing: 0.15, fontFamily: Platform.OS === 'web' ? 'Georgia' : undefined },
  headerSub: {
    color: COLORS.muted,
    fontSize: 12,
    marginTop: 3,
  },
  logoutBtn: {
    paddingHorizontal: 15,
    paddingVertical: 10,
    backgroundColor: '#19150F',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#5B4522',
  },
  logoutText: {
    color: '#E9E0D1',
    fontSize: 12,
    fontWeight: '600',
  },
  content: {
    padding: 18,
    paddingBottom: 132,
    maxWidth: 1120,
    width: '100%',
    alignSelf: 'center',
  },
  welcomeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 22,
    marginBottom: 16,
    borderRadius: 22,
    backgroundColor: '#17130D',
    borderWidth: 1,
    borderColor: '#6A512A',
    ...(Platform.OS === 'web' ? { boxShadow: '0 10px 34px rgba(231, 189, 112, 0.08)' } : {}),
  },
  welcomeCopy: {
    flex: 1,
    paddingRight: 12,
  },
  welcomeEyebrow: {
    color: '#E7BD70',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1.5,
    marginBottom: 5,
  },
  welcomeTitle: {
    color: '#F4EDE0',
    fontSize: 23,
    lineHeight: 29,
    fontWeight: '800',
    letterSpacing: 0.1,
    fontFamily: Platform.OS === 'web' ? 'Georgia' : undefined,
  },
  welcomeSub: {
    color: '#928777',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 5,
  },
  unitBadge: {
    width: 62,
    height: 62,
    borderRadius: 18,
    backgroundColor: '#211B11',
    borderWidth: 1,
    borderColor: '#6C5427',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unitBadgeTop: {
    color: '#F4EDE0',
    fontWeight: '900',
    fontSize: 13,
    letterSpacing: 1,
  },
  unitBadgeBottom: {
    color: '#F5D99A',
    fontWeight: '800',
    fontSize: 8,
    marginTop: 3,
    letterSpacing: 0.8,
  },
  card: {
    backgroundColor: '#13110E',
    borderRadius: 19,
    padding: 18,
    borderWidth: 1,
    borderColor: 'rgba(231, 189, 112, 0.22)',
    marginBottom: 16,
    ...(Platform.OS === 'web' ? { boxShadow: '0 8px 26px rgba(0, 0, 0, 0.25)' } : {}),
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  cardTitle: {
    color: '#C5B8A3',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.25,
  },
  cardText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
  },
  coordsText: {
    color: COLORS.green,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 4,
    fontFamily: Platform.OS === 'web' ? 'monospace' : undefined,
  },
  muted: {
    color: COLORS.muted,
    fontSize: 12,
  },
  liveIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.green,
  },
  liveText: {
    color: COLORS.green,
    fontSize: 11,
    fontWeight: '700',
  },
  aiCard: {
    backgroundColor: '#151108',
    borderColor: 'rgba(231, 189, 112, 0.42)',
    ...(Platform.OS === 'web' ? { boxShadow: '0 9px 28px rgba(231, 189, 112, 0.09)' } : {}),
  },
  aiCardTitle: {
    color: COLORS.purple,
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1,
  },
  aiBadge: {
    color: '#20170A',
    backgroundColor: COLORS.purple,
    fontSize: 9,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    letterSpacing: 0.7,
  },
  aiRouteLabel: {
    color: '#F4EDE0',
    fontSize: 18,
    fontWeight: '800',
    marginTop: 4,
  },
  aiViaText: {
    color: '#B8AA95',
    fontSize: 13,
    marginTop: 2,
    marginBottom: 12,
  },
  aiStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#211B11',
    padding: 10,
    borderRadius: 10,
    marginTop: 6,
  },
  aiStatItem: {
    alignItems: 'center',
    flex: 1,
  },
  aiStatVal: {
    color: '#F4EDE0',
    fontSize: 15,
    fontWeight: '800',
  },
  aiStatLbl: {
    color: '#928777',
    fontSize: 9,
    fontWeight: '700',
    marginTop: 2,
  },
  activeEmergencyCard: {
    backgroundColor: '#1B0C0B',
    borderColor: 'rgba(255, 59, 59, 0.45)',
    ...(Platform.OS === 'web'
      ? { boxShadow: '0 8px 24px rgba(255, 59, 59, 0.18)' }
      : {}),
  },
  emergencyCardTitle: {
    color: COLORS.red,
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1,
  },
  activePill: {
    backgroundColor: 'rgba(255, 59, 59, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.red,
  },
  activePillText: {
    color: COLORS.red,
    fontSize: 10,
    fontWeight: '800',
  },
  destinationText: {
    color: COLORS.muted,
    fontSize: 14,
    marginTop: 6,
  },
  boldWhite: {
    color: '#F4EDE0',
    fontWeight: '800',
  },
  etaRow: {
    color: COLORS.muted,
    fontSize: 14,
    marginTop: 4,
  },
  boldRed: {
    color: COLORS.red,
    fontWeight: '800',
  },
  signalsCount: {
    color: COLORS.green,
    fontSize: 12,
    fontWeight: '700',
  },
  notifyNextButton: {
    marginTop: 16,
    minHeight: 48,
    borderRadius: 13,
    paddingHorizontal: 12,
    paddingVertical: 14,
    backgroundColor: COLORS.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifyNextButtonText: {
    color: '#090806',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.6,
    textAlign: 'center',
  },
  signalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#342918',
  },
  statusDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  signalName: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
  signalCop: {
    color: COLORS.muted,
    fontSize: 11,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  updateRow: {
    flexDirection: 'row',
    marginTop: 6,
  },
  updateTime: {
    color: COLORS.amber,
    fontSize: 11,
    fontWeight: '700',
    marginRight: 6,
    fontFamily: Platform.OS === 'web' ? 'monospace' : undefined,
  },
  updateMsg: {
    color: '#E9E0D1',
    fontSize: 12,
    flex: 1,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 16,
    backgroundColor: 'rgba(9, 8, 6, 0.97)',
    borderTopWidth: 1,
    borderTopColor: '#342918',
  },
  sosButton: {
    backgroundColor: COLORS.red,
    borderRadius: 17,
    paddingVertical: 18,
    alignItems: 'center',
    ...(Platform.OS === 'web'
      ? { boxShadow: '0 6px 20px rgba(255, 59, 59, 0.45)' }
      : {}),
  },
  buttonDisabled: {
    opacity: 0.65,
  },
  sosButtonText: {
    color: '#F4EDE0',
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  endButton: {
    backgroundColor: COLORS.amber,
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    ...(Platform.OS === 'web'
      ? { boxShadow: '0 6px 20px rgba(245, 166, 35, 0.35)' }
      : {}),
  },
  endButtonText: {
    color: '#090806',
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 22,
    maxHeight: '92%',
    borderWidth: 1,
    borderColor: '#5B4522',
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '800',
  },
  modalSub: {
    color: COLORS.muted,
    fontSize: 12,
    marginBottom: 12,
  },
  searchInput: {
    backgroundColor: '#0E0C09',
    color: COLORS.text,
    borderRadius: 13,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: '#45351D',
    marginBottom: 8,
    fontSize: 14,
  },
  hospitalList: {
    maxHeight: 260,
    borderTopWidth: 1,
    borderTopColor: '#342918',
    marginTop: 2,
  },
  hospitalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#342918',
    backgroundColor: '#19150F',
    borderRadius: 13,
    marginTop: 8,
  },
  hospitalItemCopy: {
    flex: 1,
    paddingRight: 10,
  },
  hospitalName: {
    color: '#F4EDE0',
    fontSize: 14,
    fontWeight: '800',
  },
  hospitalCity: {
    color: '#BFB19A',
    fontSize: 11,
    marginTop: 4,
  },
  hospitalType: {
    color: '#928777',
    fontSize: 10,
    marginTop: 3,
    fontWeight: '700',
  },
  hospitalArrow: {
    color: '#F5D99A',
    fontSize: 27,
    lineHeight: 28,
    paddingHorizontal: 3,
  },
  noHospitals: {
    color: '#BFB19A',
    fontSize: 12,
    paddingVertical: 18,
    textAlign: 'center',
  },
  customDivider: {
    marginTop: 10,
    marginBottom: 8,
  },
  customDividerText: {
    color: '#B8AA95',
    fontSize: 11,
    fontWeight: '700',
  },
  customHospitalBtn: {
    backgroundColor: '#E7BD70',
    borderRadius: 13,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 4,
  },
  customHospitalBtnText: {
    color: '#20170A',
    fontWeight: '800',
    fontSize: 13,
  },
  cancelBtn: {
    marginTop: 12,
    alignItems: 'center',
    paddingVertical: 8,
  },
  cancelText: {
    color: COLORS.muted,
    fontSize: 14,
  },
});
