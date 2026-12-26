import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface MapSite { id: string; name: string; lat: number; lng: number; crewNow: number; note?: string }

const pin = (active: boolean) =>
  L.divIcon({
    className: '',
    iconSize: [34, 42],
    iconAnchor: [17, 40],
    popupAnchor: [0, -38],
    html: `<div style="position:relative;width:34px;height:42px">
      <div style="width:34px;height:34px;border-radius:50%;background:${active ? '#f5c400' : '#141d33'};border:3px solid #fff;box-shadow:0 2px 6px rgba(13,21,38,.35);display:flex;align-items:center;justify-content:center">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${active ? '#141d33' : '#fff'}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 18a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v2z"/><path d="M10 10V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5"/><path d="M4 15v-3a6 6 0 0 1 6-6"/><path d="M14 6a6 6 0 0 1 6 6v3"/></svg>
      </div>
      <div style="position:absolute;left:13px;top:31px;width:8px;height:8px;background:${active ? '#f5c400' : '#141d33'};transform:rotate(45deg);border-right:3px solid #fff;border-bottom:3px solid #fff"></div>
    </div>`,
  });

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Live map of job sites. Yellow pin = crew on site now. Click a pin for the name, click the name to open the site. */
export function JobSitesMap({ sites, linkBase = '/app/job-sites', zoom = 14 }: { sites: MapSite[]; linkBase?: string; zoom?: number }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current, { zoomControl: true, scrollWheelZoom: false, attributionControl: true }).setView([40.73, -74.2], 11);
    map.current.attributionControl.setPrefix(false); // no Leaflet label and flag; the map data credit has to stay
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    }).addTo(map.current);
    map.current.zoomControl.setPosition('bottomleft');
    layer.current = L.layerGroup().addTo(map.current);
    return () => {
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    m.invalidateSize();
    if (!sites.length) return;
    let busiest: L.Marker | null = null;
    let most = -1;
    for (const s of sites) {
      const mk = L.marker([s.lat, s.lng], { icon: pin(s.crewNow > 0), title: s.name }).addTo(g);
      mk.bindPopup(
        `<button data-site="${s.id}" style="all:unset;cursor:pointer;display:block;font:600 13px system-ui;color:#0d1526">${esc(s.name)} ›</button>
         <span style="font:12px system-ui;color:#5b6472">${esc(s.note ?? (s.crewNow > 0 ? `${s.crewNow} on site` : 'Nobody on site'))}</span>`,
        { closeButton: false, offset: [0, 0] },
      );
      mk.on('popupopen', (e) => {
        const b = (e.popup.getElement() as HTMLElement | undefined)?.querySelector('button[data-site]');
        b?.addEventListener('click', () => navigate(linkBase === '/app/job-sites' ? `${linkBase}/${s.id}` : linkBase));
      });
      if (s.crewNow > most) { most = s.crewNow; busiest = mk; }
    }
    if (sites.length === 1) m.setView([sites[0]!.lat, sites[0]!.lng], zoom);
    else m.fitBounds(L.latLngBounds(sites.map((s) => [s.lat, s.lng] as [number, number])).pad(0.25), { maxZoom: zoom });
    if (busiest && most > 0) setTimeout(() => busiest?.openPopup(), 300);
  }, [sites, navigate, linkBase, zoom]);

  return <div ref={el} className="h-full w-full" />;
}
