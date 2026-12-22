import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import {
  getMyAlerts,
  getMyHistory,
  acknowledgeAlert,
  clearAlert,
  errorMessage,
} from '../services/api';
import { connectSocket, disconnectSocket } from '../services/socket';
import {
  playAlertSiren,
  unlockAlertSound,
} from '../utils/sound';
import { notify, confirmAction } from '../utils/notify';
import GoogleAmbulanceMap from '../components/GoogleAmbulanceMap';

// Premium dark-and-gold design inspired by the user's visual reference.
// Existing API calls, polling, socket events and alert actions are preserved.
const C = {
  bg: '#090806',
  panel: '#13110E',
  panel2: '#19150F',
  panel3: '#211B11',
  line: '#342918',
  lineSoft: 'rgba(231, 189, 112,  0.16)',
  gold: '#E7BD70',
  goldLight: '#F5D99A',
  cream: '#F4EDE0',
  text: '#E9E0D1',
  muted: '#928777',
  dim: '#625A4D',
  red: '#FF756C',
  green: '#8ED8AF',
  blue: '#92BDF2',
};

const webShadow = (value) => (Platform.OS === 'web' ? { boxShadow: value } : {});

function isToday(dateStr) {
  if (!dateStr) return false;
  const d = new Date(dateStr);
  const now = new Date();
  return (
    !Number.isNaN(d.getTime()) &&
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function timeLabel(value) {
  if (!value) return 'TIME UNAVAILABLE';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'TIME UNAVAILABLE'
    : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function SectionEyebrow({ children, style }) {
  return <Text style={[styles.eyebrow, style]}>{children}</Text>;
}

function MetricCard({ index, label, value, detail, tone }) {
  const toneColor = tone === 'red' ? C.red : tone === 'green' ? C.green : C.gold;
  const glyph = tone === 'red' ? '!' : tone === 'green' ? '✓' : '↗';
  return (
    <View style={[styles.metricCard, { borderColor: toneColor + '45' }]}>
      <View style={styles.metricTopline}>
        <View style={[styles.metricGlyph, { backgroundColor: toneColor + '18', borderColor: toneColor + '45' }]}>
          <Text style={[styles.metricGlyphText, { color: toneColor }]}>{glyph}</Text>
        </View>
        <Text style={styles.metricIndex}>{index}</Text>
      </View>
      <Text style={[styles.metricValue, { color: toneColor }]}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricDetail}>{detail}</Text>
      <View style={[styles.metricAccent, { backgroundColor: toneColor }]} />
    </View>
  );
}

export default function DashboardScreen() {
  const { user, logout } = useAuth();
  const [alerts, setAlerts] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState(null);
  const [lastSynced, setLastSynced] = useState(null);
  const [googleRouteInfo, setGoogleRouteInfo] = useState(null);
  const [connectionState, setConnectionState] = useState('connecting');
  const [syncError, setSyncError] = useState('');
  const [alertsFeedAvailable, setAlertsFeedAvailable] = useState(false);
  const seenAlertIdsRef = useRef(null);
  const pollTimerRef = useRef(null);
  const mountedRef = useRef(false);
  const fetchInFlightRef = useRef(false);
  const queuedFetchRef = useRef(false);

  const fetchAllData = useCallback(async (silent = false) => {
    if (fetchInFlightRef.current) {
      queuedFetchRef.current = true;
      return;
    }
    fetchInFlightRef.current = true;
    if (!silent && mountedRef.current) setLoading(true);

    try {
      // Keep the last known good data if either endpoint fails. Never turn an API
      // failure into an empty-alert state that could mislead an operator.
      const [alertsResult, historyResult] = await Promise.allSettled([
        getMyAlerts(),
        getMyHistory(),
      ]);

      const alertsRes = alertsResult.status === 'fulfilled' ? alertsResult.value : null;
      const historyRes = historyResult.status === 'fulfilled' ? historyResult.value : null;
      const alertsOk = Boolean(alertsRes?.success && Array.isArray(alertsRes.data));
      const historyOk = Boolean(historyRes?.success && Array.isArray(historyRes.data));

      if (alertsOk) {
        const activeList = alertsRes.data;
        const knownIds = seenAlertIdsRef.current;
        const hasNewSentAlert = knownIds !== null && activeList.some((alert) =>
          alert?.status === 'sent' && alert?.id != null && !knownIds.has(String(alert.id))
        );
        if (hasNewSentAlert) playAlertSiren();

        const nextKnownIds = knownIds || new Set();
        activeList.forEach((alert) => {
          if (alert?.id != null) nextKnownIds.add(String(alert.id));
        });
        seenAlertIdsRef.current = nextKnownIds;

        if (mountedRef.current) {
          setAlerts(activeList);
          setAlertsFeedAvailable(true);
        }
      } else if (mountedRef.current) {
        setAlertsFeedAvailable(false);
      }

      if (historyOk && mountedRef.current) setHistory(historyRes.data);

      const successes = Number(alertsOk) + Number(historyOk);
      const errors = [];
      if (!alertsOk) {
        const reason = alertsResult.status === 'rejected'
          ? errorMessage(alertsResult.reason)
          : (alertsRes?.message || 'The active-alert endpoint returned an invalid response.');
        errors.push(`Active alerts: ${reason}`);
      }
      if (!historyOk) {
        const reason = historyResult.status === 'rejected'
          ? errorMessage(historyResult.reason)
          : (historyRes?.message || 'The history endpoint returned an invalid response.');
        errors.push(`History: ${reason}`);
      }

      if (mountedRef.current) {
        setConnectionState(successes === 2 ? 'connected' : successes === 1 ? 'partial' : 'error');
        setSyncError(errors.join(' · '));
        if (successes > 0) setLastSynced(new Date());
      }
    } catch (err) {
      console.warn('Dashboard fetch error:', err);
      if (mountedRef.current) {
        setConnectionState('error');
        setSyncError(errorMessage(err));
        setAlertsFeedAvailable(false);
      }
    } finally {
      fetchInFlightRef.current = false;
      if (mountedRef.current && !silent) setLoading(false);
      if (queuedFetchRef.current && mountedRef.current) {
        queuedFetchRef.current = false;
        fetchAllData(true);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const unlockAudioOnGesture = () => {
  unlockAlertSound();
};

if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlockAudioOnGesture, {
    once: true,
  });

  window.addEventListener('keydown', unlockAudioOnGesture, {
    once: true,
  });
}
    let activeSocket = null;
    let disposed = false;
    const onNewAlert = () => fetchAllData(true);

    fetchAllData(false);
    connectSocket()
      .then((s) => {
        if (disposed) {
          if (s) s.off('alert:new', onNewAlert);
          return;
        }
        activeSocket = s;
        if (s) s.on('alert:new', onNewAlert);
      })
      .catch((err) => console.warn('Socket connect failed, falling back to 5s polling:', err));

    pollTimerRef.current = setInterval(() => fetchAllData(true), 5000);
    return () => {
      disposed = true;
      mountedRef.current = false;
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (activeSocket) activeSocket.off('alert:new', onNewAlert);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.removeEventListener('pointerdown', unlockAudioOnGesture);
  window.removeEventListener('keydown', unlockAudioOnGesture);
}
      disconnectSocket();
    };
  }, [fetchAllData]);

  const handleAcknowledge = async (alertId) => {
    setActionId(alertId);
    try {
      const res = await acknowledgeAlert(alertId);
      if (res?.success) {
        await fetchAllData(true);
        notify('Alert Acknowledged', 'Emergency preemption acknowledged. Proceed to prioritize the incoming lane.');
      } else {
        notify('Could Not Acknowledge', res?.message || 'The alert was not updated. Please refresh and try again.');
      }
    } catch (err) {
      notify('Acknowledgement Error', errorMessage(err));
    } finally {
      setActionId(null);
    }
  };

  const handleClear = async (alertId) => {
    confirmAction(
      'Confirm Lane Cleared',
      'Confirm that the ambulance has crossed this junction and the priority lane is clear?',
      async () => {
        setActionId(alertId);
        try {
          const res = await clearAlert(alertId);
          if (res?.success) {
            await fetchAllData(true);
            notify('Lane Cleared', 'Junction signal marked as cleared. Green corridor verified.');
          } else {
            notify('Could Not Clear Lane', res?.message || 'The lane status was not updated. Please refresh and try again.');
          }
        } catch (err) {
          notify('Clearance Error', errorMessage(err));
        } finally {
          setActionId(null);
        }
      }
    );
  };

  const activeAlerts = alerts.filter((a) => a.status === 'sent' || a.status === 'acknowledged');
  const sentAlerts = activeAlerts.filter((a) => a.status === 'sent').length;
  const clearedTodayCount = history.filter(
    (h) => h.status === 'cleared' && isToday(h.cleared_at || h.sent_at)
  ).length;
  const totalTodayCount =
    activeAlerts.filter((alert) => isToday(alert.sent_at)).length +
    history.filter((h) => isToday(h.sent_at)).length;

  return (
    <View style={styles.container}>
      <View pointerEvents="none" style={styles.ambientGlowTop} />
      <View pointerEvents="none" style={styles.ambientGlowSide} />

      <View style={styles.topbar}>
        <View style={styles.brandGroup}>
          <View style={styles.brandMark}>
            <Text style={styles.brandMarkText}>E</Text>
            <View style={styles.brandMarkDot} />
          </View>
          <View style={styles.brandCopy}>
            <Text style={styles.brandTitle}>EACS <Text style={styles.brandTitleAccent}>/ CONTROL</Text></Text>
            <Text style={styles.brandSubtitle}>EMERGENCY AMBULANCE CORRIDOR SYSTEM</Text>
          </View>
        </View>
        <View style={styles.topbarRight}>
          <View style={styles.cityPill}><Text style={styles.cityPillText}>⌖  WARANGAL COMMAND</Text></View>
          <TouchableOpacity style={styles.logoutBtn} onPress={logout} accessibilityRole="button">
            <Text style={styles.logoutText}>Sign out ↗</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.pageIntro}>
          <View style={styles.introCopy}>
            <SectionEyebrow>DISPATCH CONSOLE  /  TRAFFIC POLICE</SectionEyebrow>
            <Text style={styles.pageTitle}>Clear the way<Text style={styles.titleGold}>.</Text></Text>
            <Text style={styles.pageSubtitle}>
              One corridor at a time. Coordinate priority lanes and keep emergency response moving through Warangal.
            </Text>
            <View style={styles.introMetaRow}>
              <View style={styles.dutyPill}><View style={styles.liveDot} /><Text style={styles.dutyPillText}>OFFICER ON DUTY</Text></View>
              <Text style={styles.officerMeta}>{user?.name || 'PC Ravi Kumar'}  ·  {user?.badge_id || 'PC-RAVI'}</Text>
            </View>
          </View>
          <View style={styles.syncCard}>
            <View style={styles.syncCardTop}>
              <View style={styles.syncIcon}><Text style={styles.syncIconText}>⌁</Text></View>
              <View style={[styles.syncLivePill, connectionState !== 'connected' && styles.syncLivePillWarning]}>
                <View style={[styles.tinyGreenDot, connectionState !== 'connected' && styles.syncStatusDotWarning]} />
                <Text style={[styles.syncLiveText, connectionState !== 'connected' && styles.syncLiveTextWarning]}>
                  {connectionState === 'connected' ? 'AUTO-REFRESH' : connectionState === 'partial' ? 'PARTIAL FEED' : connectionState === 'error' ? 'DEGRADED' : 'CONNECTING'}
                </Text>
              </View>
            </View>
            <Text style={styles.syncTitle}>Operations link</Text>
            <Text style={styles.syncDescription}>Alert feed refreshes automatically every 5 seconds.</Text>
            <View style={styles.syncDivider} />
            <View style={styles.syncFooterRow}>
              <Text style={styles.syncFooterLabel}>LAST SYNC</Text>
              <Text style={styles.syncFooterValue}>{lastSynced ? timeLabel(lastSynced) : 'CONNECTING…'}</Text>
            </View>
          </View>
        </View>

        <View style={styles.metricsGrid}>
          <MetricCard index="01" label="ACTIVE ALERTS" value={activeAlerts.length} detail={sentAlerts ? `${sentAlerts} awaiting acknowledgement` : 'No new alert awaiting acknowledgement'} tone={activeAlerts.length ? 'red' : 'gold'} />
          <MetricCard index="02" label="LANES CLEARED TODAY" value={clearedTodayCount} detail="Confirmed corridor clearances" tone="green" />
          <MetricCard index="03" label="TOTAL EVENTS TODAY" value={totalTodayCount} detail="Active + logged events" tone="gold" />
        </View>

        {connectionState === 'partial' || connectionState === 'error' ? (
          <View style={styles.connectionBanner}>
            <View style={styles.connectionBannerIcon}><Text style={styles.connectionBannerIconText}>!</Text></View>
            <View style={styles.connectionBannerCopy}>
              <Text style={styles.connectionBannerTitle}>
                {connectionState === 'partial' ? 'PARTIAL DATA FEED' : 'DISPATCH CONNECTION DEGRADED'}
              </Text>
              <Text style={styles.connectionBannerMessage}>
                {syncError || 'Could not confirm all dispatch data. Last successful data is retained.'}
              </Text>
              <Text style={styles.connectionBannerHint}>Last successful sync: {lastSynced ? timeLabel(lastSynced) : 'not available'}</Text>
            </View>
            <TouchableOpacity style={styles.connectionRetryBtn} onPress={() => fetchAllData(false)} disabled={loading} accessibilityRole="button">
              <Text style={styles.connectionRetryText}>{loading ? 'Checking…' : 'Retry'}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <GoogleAmbulanceMap onRouteInfo={setGoogleRouteInfo} />

        <View style={styles.sectionHeadingRow}>
          <View style={styles.sectionHeadingCopy}>
            <SectionEyebrow>LIVE OPERATIONS</SectionEyebrow>
            <Text style={styles.sectionTitle}>Priority corridor alerts</Text>
            <Text style={styles.sectionSubtitle}>Acknowledge incoming priority requests, then confirm the lane is clear after the ambulance passes.</Text>
          </View>
          <TouchableOpacity style={styles.refreshBtn} onPress={() => fetchAllData(false)} disabled={loading} accessibilityRole="button">
            {loading ? <ActivityIndicator color={C.gold} size="small" /> : <Text style={styles.refreshIcon}>↻</Text>}
            <Text style={styles.refreshText}>{loading ? 'Updating' : 'Refresh feed'}</Text>
          </TouchableOpacity>
        </View>

        {loading ? (
          <View style={styles.emptyState}>
            <ActivityIndicator color={C.gold} size="large" />
            <Text style={styles.emptyTitle}>Connecting to dispatch…</Text>
            <Text style={styles.emptyDescription}>Fetching assigned corridor alerts and recent clearances.</Text>
          </View>
        ) : activeAlerts.length === 0 ? (
          <View style={styles.emptyState}>
            <View style={styles.emptyIconBox}><Text style={styles.emptyIcon}>✳</Text></View>
            <SectionEyebrow>ALL QUIET FOR NOW</SectionEyebrow>
            <Text style={styles.emptyTitle}>No pending preemption alerts</Text>
            <Text style={styles.emptyDescription}>
              Your assigned junction is currently operating on normal signal cycles. New ambulance corridor requests will appear here automatically.
            </Text>
            <View style={styles.emptyStatusLine}><View style={styles.tinyGreenDot} /><Text style={styles.emptyStatusText}>AUTOMATIC MONITORING ENABLED</Text></View>
          </View>
        ) : (
          activeAlerts.map((alert, index) => {
            const isAck = alert.status === 'acknowledged';
            const googleEta = Number(googleRouteInfo?.etaMinutes);
            const routeHasValidEta =
              Boolean(googleRouteInfo) &&
              !googleRouteInfo.loading &&
              !googleRouteInfo.error &&
              Number.isFinite(googleEta) &&
              googleEta >= 0;
            const alertEmergencyId = alert.emergency_id == null ? '' : String(alert.emergency_id);
            const routeEmergencyId = googleRouteInfo?.emergencyId == null ? '' : String(googleRouteInfo.emergencyId);
            const alertDestination = String(alert.destination_label || '').trim().toLowerCase();
            const routeDestination = String(googleRouteInfo?.destinationLabel || '').trim().toLowerCase();
            const matchesGoogleRoute = routeEmergencyId && alertEmergencyId
              ? routeEmergencyId === alertEmergencyId
              : Boolean(alertDestination && routeDestination && alertDestination === routeDestination);
            const useGoogleRouteEta = routeHasValidEta && matchesGoogleRoute;
            const parsedEta = useGoogleRouteEta ? googleEta : Number.parseFloat(alert.eta_minutes);
            const etaLabel = Number.isFinite(parsedEta) && parsedEta >= 0
              ? (useGoogleRouteEta ? String(Math.max(1, Math.round(parsedEta))) : parsedEta.toFixed(1))
              : '—';
            const etaSourceLabel = useGoogleRouteEta ? 'GOOGLE MIN ETA' : 'SYSTEM MIN ETA';
            const unit = alert.unit_number || alert.vehicle_number || 'AMB-01';
            return (
              <View key={alert.id} style={[styles.alertCard, isAck ? styles.ackAlertCard : styles.emergencyAlertCard]}>
                <View style={styles.alertRail}>
                  <View style={[styles.alertRailDot, { backgroundColor: isAck ? C.blue : C.red }]} />
                </View>
                <View style={styles.alertMain}>
                  <View style={styles.alertTopRow}>
                    <View style={styles.alertHeadingGroup}>
                      <SectionEyebrow style={styles.alertEyebrow}>CORRIDOR REQUEST  /  #{String(index + 1).padStart(2, '0')}</SectionEyebrow>
                      <Text style={styles.junctionName}>{alert.junction_name || 'Assigned Junction'}</Text>
                    </View>
                    <View style={[styles.statusBadge, isAck ? styles.ackBadge : styles.emergencyBadge]}>
                      <View style={[styles.statusDot, { backgroundColor: isAck ? C.blue : C.red }]} />
                      <Text style={[styles.statusBadgeText, { color: isAck ? C.blue : C.red }]}>{isAck ? 'ACKNOWLEDGED' : 'ACTION REQUIRED'}</Text>
                    </View>
                  </View>

                  <View style={styles.routePanel}>
                    <View style={styles.routePointColumn}>
                      <View style={styles.routeOriginDot} />
                      <View style={styles.routeConnector} />
                      <View style={styles.routeDestinationDot} />
                    </View>
                    <View style={styles.routeLabels}>
                      <Text style={styles.routeLabel}>FROM · {alert.origin_label || 'Current ambulance GPS'}</Text>
                      <Text style={styles.routeLabel}>TO · {alert.destination_label || 'Emergency hospital'}</Text>
                    </View>
                    <View style={styles.routeEta}>
                      <Text style={styles.routeEtaValue}>{etaLabel}</Text>
                      <Text style={styles.routeEtaUnit}>{etaSourceLabel}</Text>
                    </View>
                  </View>

                  <View style={styles.alertFooterRow}>
                    <View style={styles.unitChip}><Text style={styles.unitChipGlyph}>✚</Text><Text style={styles.unitChipText}>{unit}</Text></View>
                    <Text style={styles.alertIdText}>PRIORITY LANE · {isAck ? 'ACK RECEIVED' : 'AWAITING RESPONSE'}</Text>
                  </View>

                  {isAck ? (
                    <TouchableOpacity
                      style={[styles.clearBtn, (actionId !== null || !alertsFeedAvailable) && styles.buttonDisabled]}
                      onPress={() => handleClear(alert.id)}
                      disabled={actionId !== null || !alertsFeedAvailable}
                      accessibilityRole="button"
                    >
                      {actionId === alert.id ? <ActivityIndicator color={C.bg} /> : <><Text style={styles.clearBtnText}>Confirm lane cleared</Text><Text style={styles.buttonArrow}>↗</Text></>}
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={[styles.ackBtn, (actionId !== null || !alertsFeedAvailable) && styles.buttonDisabled]}
                      onPress={() => handleAcknowledge(alert.id)}
                      disabled={actionId !== null || !alertsFeedAvailable}
                      accessibilityRole="button"
                    >
                      {actionId === alert.id ? <ActivityIndicator color={C.bg} /> : <><Text style={styles.ackBtnText}>Acknowledge corridor</Text><Text style={styles.buttonArrowDark}>↗</Text></>}
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })
        )}

        <View style={styles.sectionHeadingRowHistory}>
          <View>
            <SectionEyebrow>THE PAPER TRAIL</SectionEyebrow>
            <Text style={styles.sectionTitle}>Recent corridor history</Text>
          </View>
          <View style={styles.historyCountPill}><Text style={styles.historyCountText}>{history.length} LOGGED</Text></View>
        </View>

        {history.length === 0 ? (
          <View style={styles.emptyHistory}>
            <Text style={styles.emptyHistoryTitle}>No events logged yet</Text>
            <Text style={styles.emptyDescription}>Cleared corridors will appear here after the first completed event.</Text>
          </View>
        ) : (
          history.map((h, i) => (
            <View key={h.id || i} style={styles.historyCard}>
              <View style={styles.historyIconBox}><Text style={styles.historyIcon}>✓</Text></View>
              <View style={styles.historyMain}>
                <View style={styles.historyHeader}>
                  <Text style={styles.historyJunction}>{h.junction_name || 'Junction'}</Text>
                  <Text style={styles.historyTime}>{timeLabel(h.cleared_at || h.sent_at)}</Text>
                </View>
                <Text style={styles.historyRoute}>UNIT {h.unit_number || 'AMB-01'}  ·  {h.origin_label || 'Ambulance GPS'} → {h.destination_label || 'Emergency hospital'}</Text>
              </View>
              <Text style={styles.historyArrow}>↗</Text>
            </View>
          ))
        )}

        <View style={styles.footer}>
          <View style={styles.footerBrand}><View style={styles.footerMark}><Text style={styles.footerMarkText}>E</Text></View><Text style={styles.footerBrandText}>EACS <Text style={styles.footerSlash}>/</Text> WARANGAL</Text></View>
          <Text style={styles.footerNote}>EMERGENCY CORRIDOR DISPATCH · KEEP THE ROUTE CLEAR</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg, position: 'relative', overflow: 'hidden' },
  ambientGlowTop: {
    position: 'absolute', top: -190, right: -90, width: 470, height: 390, borderRadius: 240,
    backgroundColor: 'rgba(151, 103, 37, 0.055)',
    ...webShadow('0 0 130px rgba(231, 189, 112, 0.10)'),
  },
  ambientGlowSide: { position: 'absolute', top: 320, left: -220, width: 340, height: 400, borderRadius: 200, backgroundColor: 'rgba(75, 54, 25, 0.055)' },
  topbar: {
    minHeight: 82, paddingHorizontal: 28, paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: C.line,
    backgroundColor: 'rgba(12, 10, 8, 0.94)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 18,
  },
  brandGroup: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 },
  brandMark: { width: 43, height: 43, borderRadius: 15, backgroundColor: C.panel3, borderWidth: 1, borderColor: '#6A5027', justifyContent: 'center', alignItems: 'center', position: 'relative' },
  brandMarkText: { color: C.gold, fontSize: 23, fontWeight: '900', fontFamily: Platform.OS === 'web' ? 'Georgia, serif' : undefined },
  brandMarkDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.green, position: 'absolute', right: 5, bottom: 5 },
  brandCopy: { gap: 4 },
  brandTitle: { color: C.cream, fontSize: 16, fontWeight: '900', letterSpacing: 1.4 },
  brandTitleAccent: { color: C.gold, fontWeight: '600' },
  brandSubtitle: { color: C.dim, fontSize: 8, fontWeight: '800', letterSpacing: 1.3 },
  topbarRight: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' },
  cityPill: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: '#13100B' },
  cityPillText: { color: C.gold, fontSize: 9, fontWeight: '900', letterSpacing: 0.9 },
  logoutBtn: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 12, backgroundColor: '#17130D', borderWidth: 1, borderColor: '#40311C' },
  logoutText: { color: C.text, fontSize: 11, fontWeight: '700' },
  scrollContent: { paddingHorizontal: 24, paddingTop: 27, paddingBottom: 28, width: '100%', maxWidth: 1480, alignSelf: 'center' },
  pageIntro: { flexDirection: 'row', alignItems: 'stretch', justifyContent: 'space-between', gap: 24, marginBottom: 22, flexWrap: 'wrap' },
  introCopy: { flex: 1, minWidth: 280, paddingTop: 5, paddingBottom: 8, justifyContent: 'center' },
  eyebrow: { color: C.gold, fontSize: 9, fontWeight: '900', letterSpacing: 1.7, marginBottom: 9 },
  pageTitle: { color: C.cream, fontSize: 42, lineHeight: 48, fontWeight: '800', letterSpacing: -1.5, fontFamily: Platform.OS === 'web' ? 'Georgia, serif' : undefined },
  titleGold: { color: C.gold },
  pageSubtitle: { color: C.muted, fontSize: 13, lineHeight: 21, maxWidth: 630, marginTop: 9 },
  introMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 17 },
  dutyPill: { flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderColor: 'rgba(142,216,175,0.28)', backgroundColor: 'rgba(142,216,175,0.07)', borderRadius: 18, paddingHorizontal: 10, paddingVertical: 7 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.green },
  dutyPillText: { color: C.green, fontSize: 8, fontWeight: '900', letterSpacing: 0.8 },
  officerMeta: { color: C.muted, fontSize: 11 },
  syncCard: { width: 280, minWidth: 250, borderRadius: 20, borderWidth: 1, borderColor: '#45351E', backgroundColor: C.panel, padding: 18, ...webShadow('0 16px 40px rgba(0,0,0,0.25)') },
  syncCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  syncIcon: { width: 37, height: 37, borderRadius: 13, backgroundColor: '#2B2112', borderWidth: 1, borderColor: '#62491F', alignItems: 'center', justifyContent: 'center' },
  syncIconText: { color: C.gold, fontSize: 26, lineHeight: 30, fontWeight: '700' },
  syncLivePill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 15, paddingHorizontal: 9, paddingVertical: 6, backgroundColor: 'rgba(142,216,175,0.08)', borderWidth: 1, borderColor: 'rgba(142,216,175,0.18)' },
  tinyGreenDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: C.green },
  syncLiveText: { color: C.green, fontSize: 8, fontWeight: '900', letterSpacing: 0.7 },
  syncLivePillWarning: { backgroundColor: 'rgba(255,117,108,0.08)', borderColor: 'rgba(255,117,108,0.25)' },
  syncStatusDotWarning: { backgroundColor: C.red },
  syncLiveTextWarning: { color: C.red },
  syncTitle: { color: C.cream, fontSize: 17, fontWeight: '800', marginTop: 13, fontFamily: Platform.OS === 'web' ? 'Georgia, serif' : undefined },
  syncDescription: { color: C.muted, fontSize: 10, lineHeight: 16, marginTop: 5 },
  syncDivider: { height: 1, backgroundColor: C.line, marginTop: 14, marginBottom: 12 },
  syncFooterRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  syncFooterLabel: { color: C.dim, fontSize: 8, fontWeight: '900', letterSpacing: 1 },
  syncFooterValue: { color: C.goldLight, fontSize: 10, fontWeight: '800' },
  metricsGrid: { flexDirection: 'row', gap: 13, marginBottom: 31, flexWrap: 'wrap' },
  metricCard: { flex: 1, minWidth: 185, backgroundColor: C.panel, borderWidth: 1, borderRadius: 18, padding: 18, position: 'relative', overflow: 'hidden', ...webShadow('0 12px 35px rgba(0,0,0,0.18)') },
  metricTopline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  metricGlyph: { width: 34, height: 34, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  metricGlyphText: { fontSize: 17, fontWeight: '900' },
  metricIndex: { color: '#504535', fontSize: 9, fontWeight: '900', letterSpacing: 1 },
  metricValue: { fontSize: 35, lineHeight: 42, fontWeight: '800', marginTop: 16, fontFamily: Platform.OS === 'web' ? 'Georgia, serif' : undefined },
  metricLabel: { color: C.text, fontSize: 10, fontWeight: '900', letterSpacing: 1.2, marginTop: 3 },
  metricDetail: { color: C.dim, fontSize: 10, marginTop: 8, lineHeight: 15 },
  metricAccent: { position: 'absolute', bottom: 0, left: 18, right: 18, height: 2, opacity: 0.75 },
  connectionBanner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginBottom: 20, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,117,108,0.32)', backgroundColor: 'rgba(50,19,16,0.72)' },
  connectionBannerIcon: { width: 30, height: 30, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,117,108,0.4)', backgroundColor: 'rgba(255,117,108,0.12)', alignItems: 'center', justifyContent: 'center' },
  connectionBannerIconText: { color: C.red, fontWeight: '900', fontSize: 15 },
  connectionBannerCopy: { flex: 1, minWidth: 0 },
  connectionBannerTitle: { color: C.red, fontSize: 9, fontWeight: '900', letterSpacing: 1 },
  connectionBannerMessage: { color: C.text, fontSize: 10, lineHeight: 16, marginTop: 4 },
  connectionBannerHint: { color: C.muted, fontSize: 9, marginTop: 4 },
  connectionRetryBtn: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: '#6B3B34', backgroundColor: '#241411' },
  connectionRetryText: { color: C.cream, fontSize: 10, fontWeight: '800' },
  sectionHeadingRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 14, marginBottom: 14 },
  sectionHeadingCopy: { flex: 1 },
  sectionTitle: { color: C.cream, fontSize: 23, lineHeight: 29, fontWeight: '800', fontFamily: Platform.OS === 'web' ? 'Georgia, serif' : undefined },
  sectionSubtitle: { color: C.muted, fontSize: 11, lineHeight: 18, marginTop: 5, maxWidth: 700 },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 13, paddingVertical: 11, borderRadius: 13, backgroundColor: '#1E180F', borderWidth: 1, borderColor: '#5B4424', minWidth: 116 },
  refreshIcon: { color: C.gold, fontSize: 18, lineHeight: 18, fontWeight: '700' },
  refreshText: { color: C.goldLight, fontSize: 10, fontWeight: '800' },
  emptyState: { alignItems: 'center', paddingHorizontal: 22, paddingVertical: 35, borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: C.panel, ...webShadow('0 12px 30px rgba(0,0,0,0.15)') },
  emptyIconBox: { width: 58, height: 58, borderRadius: 20, backgroundColor: '#251D11', borderWidth: 1, borderColor: '#62491F', justifyContent: 'center', alignItems: 'center', marginBottom: 16 },
  emptyIcon: { color: C.gold, fontSize: 28 },
  emptyTitle: { color: C.cream, fontSize: 19, fontWeight: '800', marginTop: 7, textAlign: 'center', fontFamily: Platform.OS === 'web' ? 'Georgia, serif' : undefined },
  emptyDescription: { color: C.muted, fontSize: 11, textAlign: 'center', maxWidth: 530, lineHeight: 18, marginTop: 7 },
  emptyStatusLine: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 17, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 16, backgroundColor: '#121B14', borderWidth: 1, borderColor: '#233B2A' },
  emptyStatusText: { color: C.green, fontSize: 8, letterSpacing: 0.8, fontWeight: '900' },
  alertCard: { flexDirection: 'row', backgroundColor: C.panel, borderRadius: 20, borderWidth: 1, marginBottom: 13, overflow: 'hidden', ...webShadow('0 15px 38px rgba(0,0,0,0.2)') },
  emergencyAlertCard: { borderColor: '#5B3028', backgroundColor: '#17100D' },
  ackAlertCard: { borderColor: '#35455D', backgroundColor: '#10131A' },
  alertRail: { width: 5, backgroundColor: '#261710', alignItems: 'center', paddingTop: 24 },
  alertRailDot: { width: 5, height: 5, borderRadius: 3 },
  alertMain: { flex: 1, padding: 19 },
  alertTopRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  alertHeadingGroup: { flex: 1, minWidth: 180 },
  alertEyebrow: { marginBottom: 6, fontSize: 8 },
  junctionName: { color: C.cream, fontSize: 22, lineHeight: 27, fontWeight: '800', fontFamily: Platform.OS === 'web' ? 'Georgia, serif' : undefined },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 15, paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1 },
  emergencyBadge: { backgroundColor: 'rgba(255,117,108,0.08)', borderColor: 'rgba(255,117,108,0.35)' },
  ackBadge: { backgroundColor: 'rgba(146,189,242,0.08)', borderColor: 'rgba(146,189,242,0.3)' },
  statusDot: { width: 5, height: 5, borderRadius: 3 },
  statusBadgeText: { fontSize: 8, fontWeight: '900', letterSpacing: 0.6 },
  routePanel: { backgroundColor: 'rgba(8,7,5,0.6)', borderWidth: 1, borderColor: '#32271A', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 13, marginTop: 15, flexDirection: 'row', alignItems: 'center', minHeight: 76 },
  routePointColumn: { width: 18, alignItems: 'center', alignSelf: 'stretch', justifyContent: 'center', marginRight: 10 },
  routeOriginDot: { width: 8, height: 8, borderRadius: 4, borderWidth: 2, borderColor: C.gold, backgroundColor: C.bg },
  routeConnector: { height: 19, width: 1, backgroundColor: '#6B542E' },
  routeDestinationDot: { width: 8, height: 8, borderRadius: 2, backgroundColor: C.gold },
  routeLabels: { flex: 1, gap: 10, minWidth: 0 },
  routeLabel: { color: C.text, fontSize: 10, fontWeight: '600' },
  routeEta: { borderLeftWidth: 1, borderLeftColor: '#40321E', paddingLeft: 18, marginLeft: 12, alignItems: 'flex-end', minWidth: 80 },
  routeEtaValue: { color: C.goldLight, fontSize: 25, lineHeight: 28, fontWeight: '800', fontFamily: Platform.OS === 'web' ? 'Georgia, serif' : undefined },
  routeEtaUnit: { color: C.dim, fontSize: 8, fontWeight: '900', letterSpacing: 1, marginTop: 3 },
  alertFooterRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 13, marginBottom: 15, flexWrap: 'wrap' },
  unitChip: { flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 10, borderWidth: 1, borderColor: '#40331F', backgroundColor: '#1D170F', paddingHorizontal: 9, paddingVertical: 7 },
  unitChipGlyph: { color: C.gold, fontSize: 11 },
  unitChipText: { color: C.text, fontSize: 9, fontWeight: '900', letterSpacing: 0.6 },
  alertIdText: { color: C.dim, fontSize: 8, fontWeight: '800', letterSpacing: 0.8 },
  ackBtn: { minHeight: 44, borderRadius: 12, paddingHorizontal: 15, paddingVertical: 12, backgroundColor: C.gold, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12, ...webShadow('0 7px 20px rgba(231,189,112,0.14)') },
  ackBtnText: { color: '#1A140B', fontSize: 11, fontWeight: '900', letterSpacing: 0.2 },
  buttonArrowDark: { color: '#1A140B', fontSize: 15, fontWeight: '900' },
  clearBtn: { minHeight: 44, borderRadius: 12, paddingHorizontal: 15, paddingVertical: 12, backgroundColor: '#9BDBB6', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12, ...webShadow('0 7px 20px rgba(142,216,175,0.12)') },
  clearBtnText: { color: '#0C1810', fontSize: 11, fontWeight: '900', letterSpacing: 0.2 },
  buttonArrow: { color: '#0C1810', fontSize: 15, fontWeight: '900' },
  buttonDisabled: { opacity: 0.62 },
  sectionHeadingRowHistory: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 26, marginBottom: 13 },
  historyCountPill: { borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.panel, paddingHorizontal: 9, paddingVertical: 6 },
  historyCountText: { color: C.muted, fontSize: 8, fontWeight: '900', letterSpacing: 1 },
  emptyHistory: { padding: 18, borderRadius: 16, backgroundColor: C.panel, borderWidth: 1, borderColor: C.line },
  emptyHistoryTitle: { color: C.text, fontSize: 12, fontWeight: '800' },
  historyCard: { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 14, borderRadius: 15, borderWidth: 1, borderColor: '#2F2619', backgroundColor: C.panel, marginBottom: 8 },
  historyIconBox: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(142,216,175,0.08)', borderWidth: 1, borderColor: 'rgba(142,216,175,0.2)' },
  historyIcon: { color: C.green, fontSize: 15, fontWeight: '900' },
  historyMain: { flex: 1, minWidth: 0 },
  historyHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  historyJunction: { color: C.text, fontSize: 12, fontWeight: '800' },
  historyTime: { color: C.gold, fontSize: 9, fontWeight: '800', letterSpacing: 0.4 },
  historyRoute: { color: C.dim, fontSize: 9, lineHeight: 15, marginTop: 5 },
  historyArrow: { color: '#6B5838', fontSize: 15 },
  footer: { marginTop: 25, paddingTop: 17, borderTopWidth: 1, borderTopColor: C.line, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  footerBrand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  footerMark: { width: 24, height: 24, borderRadius: 8, backgroundColor: '#2B2112', borderWidth: 1, borderColor: '#5B4424', justifyContent: 'center', alignItems: 'center' },
  footerMarkText: { color: C.gold, fontSize: 13, fontWeight: '900' },
  footerBrandText: { color: C.text, fontSize: 9, fontWeight: '900', letterSpacing: 1.1 },
  footerSlash: { color: C.gold },
  footerNote: { color: '#534B3E', fontSize: 8, fontWeight: '800', letterSpacing: 0.8 },
});
