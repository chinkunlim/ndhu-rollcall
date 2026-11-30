import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair } from 'lucide-react';

interface Props {
  lat: number | null;
  lng: number | null;
  radiusM: number;
  enabled: boolean;
  onChangeLocation: (lat: number, lng: number) => void;
}

const NDHU_DEFAULT = { lat: 23.8943, lng: 121.5431 };

export function ClassroomMap({ lat, lng, radiusM, enabled, onChangeLocation }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);

  const centerLat = lat ?? NDHU_DEFAULT.lat;
  const centerLng = lng ?? NDHU_DEFAULT.lng;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current).setView([centerLat, centerLng], 17);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const marker = L.circleMarker([centerLat, centerLng], {
      radius: 8,
      color: '#1d4ed8',
      fillColor: '#2563eb',
      fillOpacity: 1,
      weight: 2,
    }).addTo(map);

    const circle = L.circle([centerLat, centerLng], {
      radius: radiusM,
      color: enabled ? '#2563eb' : '#94a3b8',
      fillColor: enabled ? '#3b82f6' : '#cbd5e1',
      fillOpacity: 0.18,
      weight: 2,
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onChangeLocation(e.latlng.lat, e.latlng.lng);
    });

    mapRef.current = map;
    markerRef.current = marker;
    circleRef.current = circle;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapRef.current || !markerRef.current || !circleRef.current) return;
    markerRef.current.setLatLng([centerLat, centerLng]);
    circleRef.current.setLatLng([centerLat, centerLng]);
    circleRef.current.setRadius(radiusM);
    circleRef.current.setStyle({
      color: enabled ? '#2563eb' : '#94a3b8',
      fillColor: enabled ? '#3b82f6' : '#cbd5e1',
    });
    mapRef.current.panTo([centerLat, centerLng]);
  }, [centerLat, centerLng, radiusM, enabled]);

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      onChangeLocation(pos.coords.latitude, pos.coords.longitude);
    });
  };

  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
        <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
          點擊地圖可移動教室中心點（目前座標：<code>{centerLat.toFixed(5)}, {centerLng.toFixed(5)}</code>，半徑 {radiusM}m）
        </span>
        <button type="button" className="btn btn-sm" onClick={handleUseCurrentGps}>
          <Crosshair size={14} /> 定位到我目前位置
        </button>
      </div>
      <div
        ref={containerRef}
        style={{
          height: 260,
          width: '100%',
          borderRadius: 10,
          border: '1px solid var(--border)',
          overflow: 'hidden',
        }}
      />
    </div>
  );
}
