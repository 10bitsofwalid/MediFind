// frontend/src/features/customer/components/CustomerMapView.tsx
import React, { useMemo, useState, useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ErrorBoundary } from '../../../components/ErrorBoundary';
import {
  MapPin,
  Phone,
  ExternalLink,
  Clock,
  ShieldCheck,
  Navigation,
  X,
  Car,
  Footprints,
  Map as MapIcon,
  Mountain,
  Globe,
} from 'lucide-react';
import { calculateDistanceKm } from '../utils/geoUtils';
import { getDirectionsRoute } from '../utils/routingUtils';
import type { NearbyPharmacyResult } from '../types';

export type MapTerrainId = 'street' | 'terrain' | 'satellite';

interface MapTerrainOption {
  id: MapTerrainId;
  label: string;
  url: string;
  attribution: string;
  maxZoom: number;
}

const MAP_TERRAINS: MapTerrainOption[] = [
  {
    id: 'street',
    label: 'Street',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    maxZoom: 19,
  },
  {
    id: 'terrain',
    label: 'Terrain',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution:
      'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ, TomTom, Intermap, USGS, and the GIS User Community',
    maxZoom: 19,
  },
  {
    id: 'satellite',
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution:
      'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    maxZoom: 19,
  },
];

export interface RouteInfo {
  distanceKm: number;
  durationMins: number;
  coordinates: [number, number][]; // [lat, lng] tuples for Leaflet Polyline
  source: 'osrm' | 'straight-line';
}

const ROUTE_CACHE = new Map<string, RouteInfo>();

interface CustomerMapViewProps {
  results: NearbyPharmacyResult[];
  selectedPharmacyId?: string;
  onSelectPharmacy?: (pharmacyId: string) => void;
  onViewPharmacyDetails?: (pharmacyId: string) => void;
  onCallPharmacy?: (phone: string) => void;
  onGetDirections?: (pharmacy: NearbyPharmacyResult) => void;
  centerLatitude?: number;
  centerLongitude?: number;
  height?: string;
  userLocation?: { lat: number; lng: number } | null;
  originLabel?: string;
  activeRouteDestination?: NearbyPharmacyResult | null;
  onClearRoute?: () => void;
}

const getPinColor = (status: string): string => {
  switch (status) {
    case 'available':
      return '#0A7E51';
    case 'low':
      return '#C28400';
    case 'out':
      return '#D9383A';
    default:
      return '#6C757D';
  }
};

const createColoredPinIcon = (status: string, index: number, isSelected: boolean) => {
  try {
    const Leaflet = (L as unknown as { default?: typeof L }).default || L;
    if (!Leaflet || typeof Leaflet.divIcon !== 'function') return undefined;

    const bgColor = getPinColor(status);
    const border = isSelected ? '3px solid #000000' : '2px solid #ffffff';
    const scale = isSelected ? 'transform: scale(1.15) rotate(-45deg);' : 'transform: rotate(-45deg);';
    const shadow = isSelected
      ? '0 6px 14px rgba(0, 0, 0, 0.45);'
      : '0 4px 10px rgba(23, 43, 58, 0.35);';

    return Leaflet.divIcon({
      className: `medifind-custom-pin-${status}`,
      html: `
        <div style="
          background-color: ${bgColor};
          width: 32px;
          height: 32px;
          border-radius: 50% 50% 50% 0;
          ${scale}
          border: ${border};
          box-shadow: ${shadow}
          display: flex;
          align-items: center;
          justify-content: center;
          transition: transform 0.2s ease;
        ">
          <span style="
            transform: rotate(45deg);
            color: #ffffff;
            font-size: 11px;
            font-weight: 700;
            user-select: none;
          ">${index + 1}</span>
        </div>
      `,
      iconSize: [32, 32],
      iconAnchor: [16, 32],
      popupAnchor: [0, -32],
    });
  } catch {
    return undefined;
  }
};

// Custom User / Start location pulsing pin icon (like Uber rider pin)
const createUserLocationPin = () => {
  try {
    const Leaflet = (L as unknown as { default?: typeof L }).default || L;
    if (!Leaflet || typeof Leaflet.divIcon !== 'function') return undefined;

    return Leaflet.divIcon({
      className: 'medifind-user-pin',
      html: `
        <div style="
          position: relative;
          width: 24px;
          height: 24px;
          display: flex;
          align-items: center;
          justify-content: center;
        ">
          <div style="
            position: absolute;
            width: 24px;
            height: 24px;
            border-radius: 50%;
            background-color: rgba(11, 107, 203, 0.25);
            animation: medifind-pulse 2s infinite;
          "></div>
          <div style="
            position: absolute;
            width: 14px;
            height: 14px;
            border-radius: 50%;
            background-color: #0B6BCB;
            border: 2.5px solid #ffffff;
            box-shadow: 0 2px 6px rgba(0,0,0,0.35);
          "></div>
        </div>
      `,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });
  } catch {
    return undefined;
  }
};

// Auto-fitter component to fit map bounds to the route while accounting for the top-left overlay
const MapBoundsFitter: React.FC<{ coordinates: [number, number][] }> = ({ coordinates }) => {
  const map = useMap();
  useEffect(() => {
    if (coordinates.length >= 2 && map) {
      const timer = window.setTimeout(() => {
        try {
          map.invalidateSize({ animate: false });
          const bounds = L.latLngBounds(coordinates);
          map.fitBounds(bounds, {
            paddingTopLeft: [24, 150],
            paddingBottomRight: [28, 36],
            maxZoom: 16,
            animate: true,
          });
        } catch {
          // ignore bounds errors in non-browser or detached map environments
        }
      }, 40);
      return () => window.clearTimeout(timer);
    }
  }, [coordinates, map]);

  return null;
};

// Smoothly pan map when center changes and keep Leaflet layout synced on container resize
const MapViewController: React.FC<{ lat: number; lng: number; skipPan: boolean }> = ({
  lat,
  lng,
  skipPan,
}) => {
  const map = useMap();
  const isFirstMountRef = React.useRef(true);

  useEffect(() => {
    if (!map) return;
    const container = map.getContainer();
    const timer = window.setTimeout(() => {
      try {
        map.invalidateSize({ animate: false });
      } catch {
        // ignore
      }
    }, 60);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && container) {
      observer = new ResizeObserver(() => {
        try {
          map.invalidateSize({ animate: false });
        } catch {
          // ignore
        }
      });
      observer.observe(container);
    }

    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
    };
  }, [map]);

  useEffect(() => {
    if (!map || skipPan) return;
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }
    try {
      map.panTo([lat, lng], { animate: true, duration: 0.4 });
    } catch {
      // ignore pan errors
    }
  }, [lat, lng, skipPan, map]);

  return null;
};

export const CustomerMapView: React.FC<CustomerMapViewProps> = ({
  results,
  selectedPharmacyId,
  onSelectPharmacy,
  onViewPharmacyDetails,
  onCallPharmacy,
  onGetDirections,
  centerLatitude = 23.7461,
  centerLongitude = 90.3742,
  height,
  userLocation,
  originLabel,
  activeRouteDestination,
  onClearRoute,
}) => {
  const [terrain, setTerrain] = useState<MapTerrainId>('street');
  const [routeResult, setRouteResult] = useState<{ key: string; info: RouteInfo } | null>(null);
  const [loadingRouteKey, setLoadingRouteKey] = useState<string | null>(null);

  const activeTerrain = useMemo(
    () => MAP_TERRAINS.find((t) => t.id === terrain) || MAP_TERRAINS[0],
    [terrain]
  );
  const handleViewDetails = onViewPharmacyDetails || onSelectPharmacy;

  // Resolved user origin: passed userLocation or search center coordinates
  const originLocation = useMemo<{ lat: number; lng: number }>(() => {
    if (
      userLocation &&
      Number.isFinite(userLocation.lat) &&
      Number.isFinite(userLocation.lng)
    ) {
      return userLocation;
    }
    return { lat: centerLatitude, lng: centerLongitude };
  }, [userLocation, centerLatitude, centerLongitude]);

  const routeKey = useMemo(() => {
    if (!activeRouteDestination) return '';
    return `${originLocation.lat.toFixed(5)},${originLocation.lng.toFixed(5)}->${activeRouteDestination.latitude.toFixed(5)},${activeRouteDestination.longitude.toFixed(5)}`;
  }, [activeRouteDestination, originLocation]);

  const cachedRouteInfo = routeKey ? ROUTE_CACHE.get(routeKey) ?? null : null;

  // Center coordinates fallback order: active route, selected pharmacy, first result, or default center
  const centerCoords = useMemo(() => {
    if (activeRouteDestination) {
      return { lat: activeRouteDestination.latitude, lng: activeRouteDestination.longitude };
    }
    if (selectedPharmacyId) {
      const match = results.find((r) => r.pharmacyId === selectedPharmacyId);
      if (match) return { lat: match.latitude, lng: match.longitude };
    }
    if (results.length > 0) {
      return { lat: results[0].latitude, lng: results[0].longitude };
    }
    return { lat: centerLatitude, lng: centerLongitude };
  }, [results, selectedPharmacyId, centerLatitude, centerLongitude, activeRouteDestination]);

  const selectedPharmacy = useMemo(
    () => results.find((r) => r.pharmacyId === selectedPharmacyId),
    [results, selectedPharmacyId]
  );

  // Fetch or calculate route polyline when activeRouteDestination is present and not cached
  useEffect(() => {
    if (!activeRouteDestination || !routeKey || ROUTE_CACHE.has(routeKey)) {
      return;
    }

    const startLat = originLocation.lat;
    const startLng = originLocation.lng;
    const endLat = activeRouteDestination.latitude;
    const endLng = activeRouteDestination.longitude;
    const directDistKm = calculateDistanceKm(startLat, startLng, endLat, endLng);

    if (directDistKm < 0.05) {
      const timer = setTimeout(() => {
        const nearbyInfo: RouteInfo = {
          distanceKm: directDistKm,
          durationMins: 1,
          coordinates: [
            [startLat, startLng],
            [endLat, endLng],
          ],
          source: 'straight-line',
        };
        ROUTE_CACHE.set(routeKey, nearbyInfo);
        setRouteResult({ key: routeKey, info: nearbyInfo });
      }, 0);
      return () => clearTimeout(timer);
    }

    let isMounted = true;
    const timer = setTimeout(() => {
      if (isMounted) setLoadingRouteKey(routeKey);
    }, 0);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    // Call open public OSRM driving service
    const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${startLng},${startLat};${endLng},${endLat}?overview=full&geometries=geojson`;

    fetch(osrmUrl, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error('OSRM routing request failed');
        return res.json();
      })
      .then((data) => {
        if (!isMounted) return;
        if (data.code === 'Ok' && data.routes && data.routes.length > 0) {
          const route = data.routes[0];
          // GeoJSON coords are [lng, lat] -> Leaflet requires [lat, lng]
          const coords: [number, number][] = route.geometry.coordinates.map(
            (c: [number, number]) => [c[1], c[0]]
          );
          const rawKm = route.distance / 1000;
          const distKm = rawKm < 1 ? Math.round(rawKm * 100) / 100 : Math.round(rawKm * 10) / 10;
          const durMins = Math.max(1, Math.round(route.duration / 60));

          const info: RouteInfo = {
            distanceKm: distKm,
            durationMins: durMins,
            coordinates: coords,
            source: 'osrm',
          };
          ROUTE_CACHE.set(routeKey, info);
          setRouteResult({ key: routeKey, info });
        } else {
          throw new Error('No OSRM route found');
        }
      })
      .catch(() => {
        if (!isMounted) return;
        const estimatedMins = Math.max(1, Math.round(directDistKm * 3.5));
        const fallbackInfo: RouteInfo = {
          distanceKm: directDistKm,
          durationMins: estimatedMins,
          coordinates: [
            [startLat, startLng],
            [endLat, endLng],
          ],
          source: 'straight-line',
        };
        setRouteResult({ key: routeKey, info: fallbackInfo });
      })
      .finally(() => {
        clearTimeout(timeoutId);
        if (isMounted) setLoadingRouteKey((prev) => (prev === routeKey ? null : prev));
      });

    return () => {
      isMounted = false;
      clearTimeout(timer);
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [activeRouteDestination, originLocation, routeKey]);

  const userPinIcon = useMemo(() => createUserLocationPin(), []);

  const markerIcons = useMemo(
    () =>
      results.map((pharmacy, index) => {
        const isSelected =
          pharmacy.pharmacyId === selectedPharmacyId ||
          pharmacy.pharmacyId === activeRouteDestination?.pharmacyId;
        return createColoredPinIcon(pharmacy.stockStatus, index, isSelected);
      }),
    [results, selectedPharmacyId, activeRouteDestination?.pharmacyId]
  );

  const visibleRouteInfo =
    activeRouteDestination && routeKey
      ? cachedRouteInfo || (routeResult?.key === routeKey ? routeResult.info : null)
      : null;
  const isRoutingLoading = Boolean(routeKey && loadingRouteKey === routeKey && !visibleRouteInfo);

  const externalDirectionsUrl = activeRouteDestination
    ? getDirectionsRoute({
        latitude: activeRouteDestination.latitude,
        longitude: activeRouteDestination.longitude,
        originLatitude: originLocation.lat,
        originLongitude: originLocation.lng,
        address: activeRouteDestination.address,
        pharmacyName: activeRouteDestination.pharmacyName,
      }).url
    : '#';

  const resolvedOriginText = originLabel || 'Your search location';
  const isSatellite = terrain === 'satellite';

  return (
    <div
      aria-label="Pharmacy map exploration"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        width: '100%',
      }}
    >
      {/* Top Header bar with pin count, active route indicator, and 3-terrain switcher */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-secondary)', flexWrap: 'wrap' }}>
          <MapPin size={15} color="var(--color-action-primary)" aria-hidden="true" />
          <span>Interactive Map ({results.length} pharmacies found)</span>
          {activeRouteDestination && (
            <span
              style={{
                marginLeft: '4px',
                padding: '2px 8px',
                backgroundColor: '#0B6BCB15',
                color: '#0B6BCB',
                fontSize: '11px',
                fontWeight: 700,
                borderRadius: '12px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <Navigation size={11} aria-hidden="true" />
              Route active
            </span>
          )}
        </div>

        {/* 3-Terrain Switcher (Street / Terrain / Satellite) */}
        <div
          role="group"
          aria-label="Map terrain layers"
          className="customer-segmented-toggle"
          style={{ padding: '2px' }}
        >
          {MAP_TERRAINS.map((opt) => {
            const isActive = terrain === opt.id;
            const Icon =
              opt.id === 'street' ? MapIcon : opt.id === 'terrain' ? Mountain : Globe;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTerrain(opt.id)}
                aria-pressed={isActive}
                aria-label={`${opt.label} map terrain`}
                className={`customer-segmented-btn${isActive ? ' is-active' : ''}`}
                style={{ minHeight: '30px', padding: '4px 10px', fontSize: '12px' }}
              >
                <Icon size={13} aria-hidden="true" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Map with error boundary */}
      <ErrorBoundary fallbackTitle="Map Display Unavailable — your pharmacy list below remains fully functional.">
        <div
          role="region"
          aria-label="Interactive leaflet map displaying pharmacy pins"
          className={!height ? 'responsive-map-frame' : undefined}
          style={{
            ...(height ? { height } : {}),
            width: '100%',
            borderRadius: 'var(--radius-lg)',
            overflow: 'hidden',
            border: '1px solid var(--color-border-default)',
            position: 'relative',
          }}
        >
          {/* Navigation Overlay Panel inside the map */}
          {activeRouteDestination && (
            <div className="map-route-overlay animate-drawer-in">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                  <div
                    style={{
                      width: '34px',
                      height: '34px',
                      borderRadius: '50%',
                      backgroundColor: '#0B6BCB',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Navigation size={18} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', color: '#0B6BCB' }}>
                      {isRoutingLoading ? 'Calculating quickest route...' : `From ${resolvedOriginText}`}
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#172B3A', lineHeight: 1.25 }}>
                      To {activeRouteDestination.pharmacyName}
                    </div>
                  </div>
                </div>

                {onClearRoute && (
                  <button
                    type="button"
                    onClick={onClearRoute}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      cursor: 'pointer',
                      padding: '4px',
                      borderRadius: '6px',
                      color: '#6C757D',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                    title="Exit Navigation"
                    aria-label="Exit Navigation"
                  >
                    <X size={18} />
                  </button>
                )}
              </div>

              {/* Travel metrics: Driving & Walking ETA */}
              {visibleRouteInfo && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '8px',
                    padding: '8px 12px',
                    backgroundColor: '#F4F7F9',
                    borderRadius: '8px',
                    fontSize: '13px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <Car size={16} color="#0B6BCB" />
                    <span style={{ fontWeight: 700, color: '#172B3A' }}>
                      {visibleRouteInfo.durationMins} min
                    </span>
                    <span style={{ color: '#6C757D' }}>
                      ({visibleRouteInfo.distanceKm} km{' '}
                      {visibleRouteInfo.source === 'osrm' ? 'via road' : 'direct estimate'})
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#6C757D', fontSize: '12px' }}>
                    <Footprints size={14} />
                    <span>~{Math.max(1, Math.round(visibleRouteInfo.distanceKm * 14))} min walk</span>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginTop: '2px' }}>
                <span style={{ fontSize: '11px', color: '#5A6E7C' }}>
                  {activeRouteDestination.address}
                </span>

                <a
                  href={externalDirectionsUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '11px',
                    fontWeight: 600,
                    color: '#0B6BCB',
                    textDecoration: 'none',
                    padding: '4px 8px',
                    borderRadius: '6px',
                    backgroundColor: '#0B6BCB10',
                  }}
                >
                  <span>Google Maps app</span>
                  <ExternalLink size={11} />
                </a>
              </div>
            </div>
          )}

          <MapContainer
            center={[centerCoords.lat, centerCoords.lng]}
            zoom={14}
            scrollWheelZoom={true}
            style={{ height: '100%', width: '100%' }}
          >
            <TileLayer
              key={activeTerrain.id}
              attribution={activeTerrain.attribution}
              url={activeTerrain.url}
              maxZoom={activeTerrain.maxZoom}
            />

            <MapViewController
              lat={centerCoords.lat}
              lng={centerCoords.lng}
              skipPan={Boolean(visibleRouteInfo && visibleRouteInfo.coordinates.length > 0)}
            />

            {/* Auto-fit map to route bounds */}
            {visibleRouteInfo && visibleRouteInfo.coordinates.length > 0 && (
              <MapBoundsFitter coordinates={visibleRouteInfo.coordinates} />
            )}

            {/* User starting location marker if route is active or user coords exist */}
            {(activeRouteDestination || (userLocation && Number.isFinite(userLocation.lat))) && (
              <Marker
                position={[originLocation.lat, originLocation.lng]}
                icon={userPinIcon}
              >
                <Popup>
                  <div style={{ fontSize: '12px', fontWeight: 600, padding: '2px' }}>
                    Starting from: {resolvedOriginText}
                  </div>
                </Popup>
              </Marker>
            )}

            {/* High-contrast Route Polyline across Street, Terrain, and Satellite layers */}
            {visibleRouteInfo && visibleRouteInfo.coordinates.length > 0 && (
              <>
                <Polyline
                  positions={visibleRouteInfo.coordinates}
                  pathOptions={{
                    color: isSatellite ? '#FFFFFF' : '#074882',
                    weight: 9,
                    opacity: isSatellite ? 0.85 : 0.45,
                    lineCap: 'round',
                    lineJoin: 'round',
                  }}
                />
                <Polyline
                  positions={visibleRouteInfo.coordinates}
                  pathOptions={{
                    color: isSatellite ? '#00B4D8' : '#0B6BCB',
                    weight: 5,
                    opacity: 0.98,
                    dashArray: visibleRouteInfo.source === 'straight-line' ? '8 8' : undefined,
                    lineCap: 'round',
                    lineJoin: 'round',
                  }}
                />
              </>
            )}

            {results.map((pharmacy, index) => {
              const pinIcon = markerIcons[index];

              return (
                <Marker
                  key={pharmacy.pharmacyId}
                  position={[pharmacy.latitude, pharmacy.longitude]}
                  icon={pinIcon}
                  eventHandlers={{
                    click: () => {
                      if (onSelectPharmacy) {
                        onSelectPharmacy(pharmacy.pharmacyId);
                      }
                    },
                  }}
                >
                  <Popup>
                    <div style={{ minWidth: '200px', maxWidth: '260px', padding: '4px', fontSize: '12px', lineHeight: '1.4' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginBottom: '4px' }}>
                        <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--color-text-primary)' }}>
                          {index + 1}. {pharmacy.pharmacyName}
                        </span>
                        {pharmacy.isVerified && (
                          <span
                            title="Verified Pharmacy"
                            style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--color-action-primary)' }}
                          >
                            <ShieldCheck size={14} aria-label="Verified" />
                          </span>
                        )}
                      </div>

                      <div style={{ color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                        {pharmacy.address} • <strong>{pharmacy.distanceKm} km</strong>
                      </div>

                      {/* Stock availability banner in popup */}
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '3px 8px',
                          borderRadius: 'var(--radius-sm)',
                          backgroundColor: `${getPinColor(pharmacy.stockStatus)}18`,
                          color: getPinColor(pharmacy.stockStatus),
                          fontWeight: 700,
                          fontSize: '11px',
                          marginBottom: '8px',
                        }}
                      >
                        <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: getPinColor(pharmacy.stockStatus) }} />
                        <span>
                          {pharmacy.stockStatus === 'available'
                            ? `Available (${pharmacy.quantity ?? 'In stock'})`
                            : pharmacy.stockStatus === 'low'
                            ? `Low stock (${pharmacy.quantity ?? 'Limited'})`
                            : pharmacy.stockStatus === 'out'
                            ? 'Out of stock'
                            : 'Unverified'}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--color-text-muted)', fontSize: '11px', marginBottom: '8px' }}>
                        <Clock size={12} aria-hidden="true" />
                        <span>{pharmacy.isOpen ? 'Open Now' : 'Closed today'}</span>
                      </div>

                      {/* Action buttons inside popup */}
                      <div style={{ display: 'flex', gap: '6px', marginTop: '4px', flexWrap: 'wrap' }}>
                        {onGetDirections && (
                          <button
                            type="button"
                            onClick={() => onGetDirections(pharmacy)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '4px',
                              padding: '5px 8px',
                              borderRadius: 'var(--radius-sm)',
                              backgroundColor: '#0B6BCB',
                              color: '#fff',
                              border: 'none',
                              fontSize: '11px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            <Navigation size={12} aria-hidden="true" />
                            <span>Route</span>
                          </button>
                        )}
                        {handleViewDetails && (
                          <button
                            type="button"
                            onClick={() => handleViewDetails(pharmacy.pharmacyId)}
                            style={{
                              flex: 1,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '4px',
                              padding: '5px 8px',
                              borderRadius: 'var(--radius-sm)',
                              backgroundColor: 'var(--color-action-primary)',
                              color: '#fff',
                              border: 'none',
                              fontSize: '11px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            <ExternalLink size={12} aria-hidden="true" />
                            <span>Details</span>
                          </button>
                        )}
                        {pharmacy.phone && onCallPharmacy && (
                          <button
                            type="button"
                            onClick={() => {
                              if (pharmacy.phone) onCallPharmacy(pharmacy.phone);
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '4px',
                              padding: '5px 8px',
                              borderRadius: 'var(--radius-sm)',
                              backgroundColor: 'var(--color-surface-panel)',
                              color: 'var(--color-text-primary)',
                              border: '1px solid var(--color-border-default)',
                              fontSize: '11px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                            aria-label={`Call ${pharmacy.pharmacyName}`}
                          >
                            <Phone size={12} aria-hidden="true" />
                            <span>Call</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </Popup>
                </Marker>
              );
            })}
          </MapContainer>
        </div>
      </ErrorBoundary>

      {/* Selected pharmacy synchronization card (under map when one is selected) */}
      {selectedPharmacy && (
        <div
          role="region"
          aria-label="Selected pharmacy details"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-surface-panel)',
            border: '2px solid var(--color-action-primary)',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-action-primary)' }}>
                Selected Pin:
              </span>
              <strong style={{ fontSize: '14px', color: 'var(--color-text-primary)' }}>
                {selectedPharmacy.pharmacyName}
              </strong>
            </div>
            <p style={{ margin: '3px 0 0', fontSize: '12px', color: 'var(--color-text-secondary)' }}>
              {selectedPharmacy.address} • {selectedPharmacy.distanceKm} km away
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {onGetDirections && (
              <button
                type="button"
                onClick={() => onGetDirections(selectedPharmacy)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: '#0B6BCB12',
                  color: '#0B6BCB',
                  border: '1px solid #0B6BCB40',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Navigation size={13} aria-hidden="true" />
                <span>Directions</span>
              </button>
            )}
            {selectedPharmacy.phone && onCallPharmacy && (
              <button
                type="button"
                onClick={() => {
                  if (selectedPharmacy.phone) onCallPharmacy(selectedPharmacy.phone);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--color-surface-panel)',
                  border: '1px solid var(--color-border-default)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Phone size={13} aria-hidden="true" />
                <span>Call ({selectedPharmacy.phone})</span>
              </button>
            )}

            {handleViewDetails && (
              <button
                type="button"
                onClick={() => handleViewDetails(selectedPharmacy.pharmacyId)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--color-action-primary)',
                  color: '#fff',
                  border: 'none',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <span>View Full Details &rarr;</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Map Legend & Parity Notice */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          padding: '8px 12px',
          backgroundColor: 'var(--color-surface-panel)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--color-border-default)',
          fontSize: '11px',
          color: 'var(--color-text-secondary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#0A7E51' }} />
            <span>Available</span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#C28400' }} />
            <span>Low stock</span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#D9383A' }} />
            <span>Out of stock</span>
          </span>
        </div>
        <span>Click any pin to inspect stock & directions. Both map and list show identical real-time data.</span>
      </div>
    </div>
  );
};
