"use client";

import maplibregl, {
  type GeoJSONSource,
  type Map as MapLibreMap,
  type Marker as MapLibreMarker,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { circlePolygonRing, SIERRA_LEONE_CENTER } from "@/lib/transport/geo";
import { getMapStyleConfig } from "@/lib/transport/map-config";
import {
  TransportMapContext,
  type AccuracyCircleSpec,
  type ClusterPoint,
  type LatLngPoint,
  type MapMarkerSpec,
  type PolylineStyle,
  type TransportMapApi,
} from "./map-context";
import { createMarkerElement, markerAnchor, renderMarkerElement } from "./marker-dom";

export type TransportMapProps = {
  className?: string;
  initialCenter?: LatLngPoint;
  initialZoom?: number;
  interactive?: boolean;
  onMapClick?: (coords: LatLngPoint) => void;
  onReady?: () => void;
  children?: ReactNode;
};

type ManagedMarker = { marker: MapLibreMarker; el: HTMLDivElement; kind: MapMarkerSpec["kind"] };
type ClusterEntry = { points: ClusterPoint[]; onPointClick?: (pointId: string) => void };

const LINE_SOURCE_PREFIX = "transport-line-";
const CIRCLE_SOURCE_PREFIX = "transport-circle-";
const CLUSTER_SOURCE_PREFIX = "transport-cluster-";

function clusterFontStack(provider: string): string[] {
  return provider === "maptiler"
    ? ["Open Sans Regular", "Arial Unicode MS Regular"]
    : ["Noto Sans Regular", "Arial Unicode MS Regular"];
}

export default function TransportMap({
  className = "",
  initialCenter = SIERRA_LEONE_CENTER,
  initialZoom = 12,
  interactive = true,
  onMapClick,
  onReady,
  children,
}: TransportMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const loadedRef = useRef(false);

  const specRef = useRef(new Map<string, MapMarkerSpec>());
  const markerObjectsRef = useRef(new Map<string, ManagedMarker>());
  const markerAnimsRef = useRef(new Map<string, number>());
  const polylinesRef = useRef(new Map<string, { coordinates: [number, number][]; style: PolylineStyle }>());
  const circlesRef = useRef(new Map<string, AccuracyCircleSpec>());
  const clustersRef = useRef(new Map<string, ClusterEntry>());

  const onMapClickRef = useRef(onMapClick);
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onMapClickRef.current = onMapClick;
    onReadyRef.current = onReady;
  });

  const [styleReady, setStyleReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const update = () => setOffline(!window.navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  const applyMarker = useCallback((id: string) => {
    const map = mapRef.current;
    if (!map) return;
    const spec = specRef.current.get(id);
    if (!spec) return;
    const existing = markerObjectsRef.current.get(id);

    if (existing && existing.kind !== spec.kind) {
      const raf = markerAnimsRef.current.get(id);
      if (raf) window.cancelAnimationFrame(raf);
      markerAnimsRef.current.delete(id);
      existing.marker.remove();
      markerObjectsRef.current.delete(id);
    }

    const current = markerObjectsRef.current.get(id);
    const target: [number, number] = [spec.longitude, spec.latitude];

    if (current) {
      renderMarkerElement(current.el, spec);
      const lngLat = current.marker.getLngLat();
      const dLng = Math.abs(lngLat.lng - target[0]);
      const dLat = Math.abs(lngLat.lat - target[1]);
      if (dLng > 1e-7 || dLat > 1e-7) {
        const previous = markerAnimsRef.current.get(id);
        if (previous) window.cancelAnimationFrame(previous);
        const fromLng = lngLat.lng;
        const fromLat = lngLat.lat;
        const started = performance.now();
        const duration = 550;
        const step = (now: number) => {
          const t = Math.min(1, (now - started) / duration);
          const eased = 1 - Math.pow(1 - t, 3);
          current.marker.setLngLat([
            fromLng + (target[0] - fromLng) * eased,
            fromLat + (target[1] - fromLat) * eased,
          ]);
          if (t < 1) {
            markerAnimsRef.current.set(id, window.requestAnimationFrame(step));
          } else {
            markerAnimsRef.current.delete(id);
          }
        };
        markerAnimsRef.current.set(id, window.requestAnimationFrame(step));
      }
      return;
    }

    const el = createMarkerElement(spec);
    const marker = new maplibregl.Marker({ element: el, anchor: markerAnchor(spec.kind) })
      .setLngLat(target)
      .addTo(map);
    markerObjectsRef.current.set(id, { marker, el, kind: spec.kind });
  }, []);

  const applyPolyline = useCallback((id: string) => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const entry = polylinesRef.current.get(id);
    if (!entry) return;
    const sourceId = `${LINE_SOURCE_PREFIX}${id}`;
    const casingId = `${sourceId}-casing`;
    const lineId = `${sourceId}-line`;
    const data = {
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: entry.coordinates },
    };
    const existing = map.getSource(sourceId) as GeoJSONSource | undefined;
    if (existing) {
      existing.setData(data as never);
      if (map.getLayer(lineId)) {
        map.setPaintProperty(lineId, "line-color", entry.style.colour);
        map.setPaintProperty(lineId, "line-width", entry.style.width ?? 5);
      }
      return;
    }
    map.addSource(sourceId, { type: "geojson", data: data as never });
    map.addLayer({
      id: casingId,
      type: "line",
      source: sourceId,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-width": (entry.style.width ?? 5) + 3, "line-opacity": 0.9 },
    });
    map.addLayer({
      id: lineId,
      type: "line",
      source: sourceId,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": entry.style.colour,
        "line-width": entry.style.width ?? 5,
        "line-opacity": 0.95,
        ...(entry.style.dashed ? { "line-dasharray": [1.5, 1.2] } : {}),
      },
    });
  }, []);

  const applyCircle = useCallback((id: string) => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const circle = circlesRef.current.get(id);
    if (!circle) return;
    const sourceId = `${CIRCLE_SOURCE_PREFIX}${id}`;
    const fillId = `${sourceId}-fill`;
    const outlineId = `${sourceId}-outline`;
    const colour = circle.colour ?? "#2563eb";
    const ring = circlePolygonRing(circle.latitude, circle.longitude, circle.radius_m);
    const data = {
      type: "Feature",
      properties: {},
      geometry: { type: "Polygon", coordinates: [ring] },
    };
    const existing = map.getSource(sourceId) as GeoJSONSource | undefined;
    if (existing) {
      existing.setData(data as never);
      if (map.getLayer(fillId)) map.setPaintProperty(fillId, "fill-color", colour);
      if (map.getLayer(outlineId)) map.setPaintProperty(outlineId, "line-color", colour);
      return;
    }
    map.addSource(sourceId, { type: "geojson", data: data as never });
    map.addLayer({
      id: fillId,
      type: "fill",
      source: sourceId,
      paint: { "fill-color": colour, "fill-opacity": 0.12 },
    });
    map.addLayer({
      id: outlineId,
      type: "line",
      source: sourceId,
      paint: { "line-color": colour, "line-width": 1, "line-opacity": 0.5 },
    });
  }, []);

  const removeClusterLayers = useCallback((map: MapLibreMap, id: string) => {
    const sourceId = `${CLUSTER_SOURCE_PREFIX}${id}`;
    const layers = [`${sourceId}-clusters`, `${sourceId}-count`, `${sourceId}-points`];
    for (const layerId of layers) {
      if (map.getLayer(layerId)) {
        (
          map as unknown as {
            off: (type: string, layerId: string) => MapLibreMap;
          }
        ).off("click", layerId);
        map.removeLayer(layerId);
      }
    }
    if (map.getSource(sourceId)) map.removeSource(sourceId);
  }, []);

  const applyCluster = useCallback(
    (id: string) => {
      const map = mapRef.current;
      if (!map || !loadedRef.current) return;
      const entry = clustersRef.current.get(id);
      if (!entry) return;
      const sourceId = `${CLUSTER_SOURCE_PREFIX}${id}`;
      const clusterLayer = `${sourceId}-clusters`;
      const countLayer = `${sourceId}-count`;
      const pointsLayer = `${sourceId}-points`;
      const data = {
        type: "FeatureCollection",
        features: entry.points.map((point) => ({
          type: "Feature",
          properties: {
            pointId: point.id,
            colour: point.colour ?? "#f97316",
            title: point.title ?? "",
          },
          geometry: { type: "Point", coordinates: [point.longitude, point.latitude] },
        })),
      };
      const existing = map.getSource(sourceId) as GeoJSONSource | undefined;
      if (existing) {
        existing.setData(data as never);
        return;
      }
      map.addSource(sourceId, {
        type: "geojson",
        data: data as never,
        cluster: true,
        clusterRadius: 46,
        clusterMaxZoom: 14,
      });
      map.addLayer({
        id: clusterLayer,
        type: "circle",
        source: sourceId,
        filter: ["has", "point_count"],
        paint: {
          "circle-color": "#f97316",
          "circle-radius": ["step", ["get", "point_count"], 15, 5, 19, 15, 25, 40, 31],
          "circle-stroke-width": 3,
          "circle-stroke-color": "#ffffff",
          "circle-opacity": 0.92,
        },
      });
      map.addLayer({
        id: countLayer,
        type: "symbol",
        source: sourceId,
        filter: ["has", "point_count"],
        layout: {
          "text-field": ["get", "point_count_abbreviated"],
          "text-font": clusterFontStack(getMapStyleConfig().provider),
          "text-size": 12,
        },
        paint: { "text-color": "#ffffff" },
      });
      map.addLayer({
        id: pointsLayer,
        type: "circle",
        source: sourceId,
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["coalesce", ["get", "colour"], "#f97316"],
          "circle-radius": 9,
          "circle-stroke-width": 2.5,
          "circle-stroke-color": "#ffffff",
        },
      });
      map.on("click", clusterLayer, (event) => {
        const feature = map.queryRenderedFeatures(event.point, { layers: [clusterLayer] })[0];
        if (!feature) return;
        const clusterId = feature.properties?.cluster_id;
        const source = map.getSource(sourceId) as GeoJSONSource | null;
        const coordinates = (feature.geometry as { coordinates?: [number, number] })?.coordinates;
        if (!source || typeof clusterId !== "number" || !coordinates) return;
        source
          .getClusterExpansionZoom(clusterId)
          .then((zoom) => map.easeTo({ center: coordinates, zoom }))
          .catch(() => undefined);
      });
      map.on("click", pointsLayer, (event) => {
        const feature = map.queryRenderedFeatures(event.point, { layers: [pointsLayer] })[0];
        const pointId = feature?.properties?.pointId;
        if (typeof pointId === "string") {
          clustersRef.current.get(id)?.onPointClick?.(pointId);
        }
      });
      for (const layerId of [clusterLayer, pointsLayer]) {
        map.on("mouseenter", layerId, () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", layerId, () => {
          map.getCanvas().style.cursor = "";
        });
      }
    },
    []
  );

  const flushLayers = useCallback(() => {
    for (const id of polylinesRef.current.keys()) applyPolyline(id);
    for (const id of circlesRef.current.keys()) applyCircle(id);
    for (const id of clustersRef.current.keys()) applyCluster(id);
  }, [applyPolyline, applyCircle, applyCluster]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    loadedRef.current = false;
    const markerAnims = markerAnimsRef.current;
    const markerObjects = markerObjectsRef.current;
    const markerSpecs = specRef.current;

    const styleConfig = getMapStyleConfig();
    let map: MapLibreMap;
    try {
      map = new maplibregl.Map({
        container,
        style: styleConfig.styleUrl,
        center: [initialCenter.longitude, initialCenter.latitude],
        zoom: initialZoom,
        interactive,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
    } catch {
      queueMicrotask(() => {
        if (cancelled) return;
        setFailed(true);
        setLoading(false);
      });
      return;
    }
    mapRef.current = map;

    const timeoutId = window.setTimeout(() => {
      if (cancelled || loadedRef.current) return;
      setFailed(true);
      setLoading(false);
    }, 20000);

    map.on("load", () => {
      if (cancelled) return;
      loadedRef.current = true;
      window.clearTimeout(timeoutId);
      setStyleReady(true);
      setLoading(false);
      for (const id of markerSpecs.keys()) applyMarker(id);
      flushLayers();
      onReadyRef.current?.();
    });

    map.on("error", (event) => {
      if (cancelled || loadedRef.current) return;
      const message = String(
        (event as unknown as { error?: { message?: string } }).error?.message ?? ""
      );
      if (/style|fetch|network|load|failed|404|403|401/i.test(message) || !window.navigator.onLine) {
        setFailed(true);
        setLoading(false);
      }
    });

    map.on("click", (event) => {
      onMapClickRef.current?.({
        latitude: event.lngLat.lat,
        longitude: event.lngLat.lng,
      });
    });

    const resizeObserver = new ResizeObserver(() => {
      try {
        map.resize();
      } catch {
        // Map was removed while the observer callback was queued.
      }
    });
    resizeObserver.observe(container);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      resizeObserver.disconnect();
      for (const raf of markerAnims.values()) window.cancelAnimationFrame(raf);
      markerAnims.clear();
      for (const managed of markerObjects.values()) managed.marker.remove();
      markerObjects.clear();
      mapRef.current = null;
      loadedRef.current = false;
      try {
        map.remove();
      } catch {
        // ignore teardown races
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const setMarker = useCallback(
    (spec: MapMarkerSpec) => {
      specRef.current.set(spec.id, spec);
      applyMarker(spec.id);
    },
    [applyMarker]
  );

  const removeMarker = useCallback((id: string) => {
    const raf = markerAnimsRef.current.get(id);
    if (raf) window.cancelAnimationFrame(raf);
    markerAnimsRef.current.delete(id);
    const existing = markerObjectsRef.current.get(id);
    if (existing) {
      existing.marker.remove();
      markerObjectsRef.current.delete(id);
    }
    specRef.current.delete(id);
  }, []);

  const setPolyline = useCallback(
    (id: string, coordinates: [number, number][], style?: PolylineStyle) => {
      polylinesRef.current.set(id, {
        coordinates,
        style: style ?? { colour: "#f97316", width: 5 },
      });
      applyPolyline(id);
    },
    [applyPolyline]
  );

  const removePolyline = useCallback((id: string) => {
    polylinesRef.current.delete(id);
    const map = mapRef.current;
    if (!map) return;
    const sourceId = `${LINE_SOURCE_PREFIX}${id}`;
    for (const layerId of [`${sourceId}-line`, `${sourceId}-casing`]) {
      if (map.getLayer(layerId)) map.removeLayer(layerId);
    }
    if (map.getSource(sourceId)) map.removeSource(sourceId);
  }, []);

  const setCircle = useCallback(
    (id: string, circle: AccuracyCircleSpec) => {
      circlesRef.current.set(id, circle);
      applyCircle(id);
    },
    [applyCircle]
  );

  const removeCircle = useCallback((id: string) => {
    circlesRef.current.delete(id);
    const map = mapRef.current;
    if (!map) return;
    const sourceId = `${CIRCLE_SOURCE_PREFIX}${id}`;
    for (const layerId of [`${sourceId}-outline`, `${sourceId}-fill`]) {
      if (map.getLayer(layerId)) map.removeLayer(layerId);
    }
    if (map.getSource(sourceId)) map.removeSource(sourceId);
  }, []);

  const setClusterSource = useCallback(
    (id: string, points: ClusterPoint[], onPointClick?: (pointId: string) => void) => {
      clustersRef.current.set(id, { points, onPointClick });
      applyCluster(id);
    },
    [applyCluster]
  );

  const clearClusterSource = useCallback(
    (id: string) => {
      clustersRef.current.delete(id);
      const map = mapRef.current;
      if (map) removeClusterLayers(map, id);
    },
    [removeClusterLayers]
  );

  const flyTo = useCallback((latitude: number, longitude: number, zoom?: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({
      center: [longitude, latitude],
      zoom: zoom ?? Math.max(map.getZoom(), 14),
      duration: 700,
    });
  }, []);

  const fitBounds = useCallback((points: LatLngPoint[], padding = 56) => {
    const map = mapRef.current;
    if (!map || points.length === 0) return;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const point of points) {
      if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) continue;
      minLat = Math.min(minLat, point.latitude);
      maxLat = Math.max(maxLat, point.latitude);
      minLng = Math.min(minLng, point.longitude);
      maxLng = Math.max(maxLng, point.longitude);
    }
    if (!Number.isFinite(minLat)) return;
    if (maxLat - minLat < 1e-6 && maxLng - minLng < 1e-6) {
      map.easeTo({ center: [minLng, minLat], zoom: 14, duration: 500 });
      return;
    }
    map.fitBounds(
      [
        [minLng, minLat],
        [maxLng, maxLat],
      ],
      { padding, maxZoom: 15, duration: 500 }
    );
  }, []);

  const zoomIn = useCallback(() => {
    mapRef.current?.zoomIn({ duration: 250 });
  }, []);

  const zoomOut = useCallback(() => {
    mapRef.current?.zoomOut({ duration: 250 });
  }, []);

  const api = useMemo<TransportMapApi>(
    () => ({
      ready: styleReady,
      setMarker,
      removeMarker,
      setPolyline,
      removePolyline,
      setCircle,
      removeCircle,
      setClusterSource,
      clearClusterSource,
      flyTo,
      fitBounds,
      zoomIn,
      zoomOut,
    }),
    [
      styleReady,
      setMarker,
      removeMarker,
      setPolyline,
      removePolyline,
      setCircle,
      removeCircle,
      setClusterSource,
      clearClusterSource,
      flyTo,
      fitBounds,
      zoomIn,
      zoomOut,
    ]
  );

  return (
    <TransportMapContext.Provider value={api}>
    <div
      className={`relative overflow-hidden rounded-2xl border border-border bg-gray-100 ${className}`}
    >
      <div ref={containerRef} className="absolute inset-0 z-0" />

      {loading && !failed ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-gray-100/80">
          <div className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-muted shadow-sm">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
            Loading map…
          </div>
        </div>
      ) : null}

      {failed ? (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-gray-50 px-6 text-center">
          <p className="text-sm font-semibold text-foreground">The map could not be loaded.</p>
          <p className="max-w-sm text-xs text-muted">
            Check your internet connection. Live driver and trip information is still available
            in the lists on this page.
          </p>
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setStyleReady(false);
              setLoading(true);
              setAttempt((value) => value + 1);
            }}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-foreground hover:bg-primary-hover"
          >
            Retry map
          </button>
        </div>
      ) : null}

      {offline ? (
        <div
          role="status"
          className="absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-full bg-foreground px-3 py-1 text-xs font-semibold text-white shadow"
        >
          You are offline. Map and live data will resume when you reconnect.
        </div>
      ) : null}

      {children}
    </div>
    </TransportMapContext.Provider>
  );
}
