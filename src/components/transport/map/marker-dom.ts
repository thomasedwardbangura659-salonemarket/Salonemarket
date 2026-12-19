"use client";

import { categoryIconSvg, safeHexColour } from "@/lib/transport/icons";
import type { MapMarkerSpec } from "./map-context";

const AMBER = "#f97316";
const STALE_COLOUR = "#94a3b8";

function applyStyles(el: HTMLElement, styles: Partial<CSSStyleDeclaration>) {
  Object.assign(el.style, styles);
}

function makeDiv(styles: Partial<CSSStyleDeclaration>): HTMLDivElement {
  const node = document.createElement("div");
  applyStyles(node, styles);
  return node;
}

function pinIconSvg(icon: string | undefined): HTMLDivElement {
  const wrapper = document.createElement("div");
  wrapper.style.cssText = "width:18px;height:18px;display:flex;align-items:center;justify-content:center;pointer-events:none;";
  wrapper.innerHTML = categoryIconSvg(icon, "#ffffff");
  return wrapper;
}

function renderDriverPin(el: HTMLDivElement, spec: MapMarkerSpec, vehicle: boolean) {
  const colour = spec.stale ? STALE_COLOUR : safeHexColour(spec.colour, AMBER);
  el.style.cssText =
    "display:flex;flex-direction:column;align-items:center;justify-content:flex-end;cursor:pointer;width:auto;min-width:34px;height:44px;line-height:1;font-family:inherit;";
  el.replaceChildren();

  if (vehicle && spec.label) {
    const badge = makeDiv({
      display: "flex",
      alignItems: "center",
      gap: "4px",
      background: colour,
      color: "#ffffff",
      border: "2px solid #ffffff",
      borderRadius: "8px",
      padding: "3px 7px",
      fontSize: "11px",
      fontWeight: "700",
      boxShadow: "0 2px 6px rgba(15,23,42,0.3)",
    });
    const icon = document.createElement("span");
    icon.style.cssText = "display:inline-flex;width:14px;height:14px;";
    icon.innerHTML = categoryIconSvg(spec.icon, "#ffffff");
    const label = document.createElement("span");
    label.textContent = spec.label;
    label.style.whiteSpace = "nowrap";
    badge.append(icon, label);
    el.appendChild(badge);
    return;
  }

  const circle = makeDiv({
    width: "34px",
    height: "34px",
    borderRadius: "50%",
    background: colour,
    border: "3px solid #ffffff",
    boxShadow: spec.selected
      ? `0 0 0 4px rgba(249,115,22,0.45), 0 3px 8px rgba(15,23,42,0.35)`
      : "0 2px 6px rgba(15,23,42,0.35)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    filter: spec.stale ? "grayscale(1)" : "none",
    opacity: spec.stale ? "0.6" : "1",
    boxSizing: "border-box",
  });
  circle.appendChild(pinIconSvg(spec.icon));
  el.appendChild(circle);

  const tail = makeDiv({
    width: "10px",
    height: "10px",
    background: colour,
    transform: "rotate(45deg)",
    marginTop: "-6px",
    borderRadius: "2px",
    filter: spec.stale ? "grayscale(1)" : "none",
    opacity: spec.stale ? "0.6" : "1",
  });
  el.appendChild(tail);
}

function renderPersonDot(el: HTMLDivElement, colour: string) {
  el.style.cssText =
    "width:20px;height:20px;display:flex;align-items:center;justify-content:center;pointer-events:auto;";
  el.replaceChildren();
  const outer = makeDiv({
    width: "20px",
    height: "20px",
    borderRadius: "50%",
    background: "rgba(37,99,235,0.22)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    boxSizing: "border-box",
  });
  const inner = makeDiv({
    width: "14px",
    height: "14px",
    borderRadius: "50%",
    background: colour,
    border: "3px solid #ffffff",
    boxShadow: "0 1px 4px rgba(15,23,42,0.4)",
    boxSizing: "border-box",
  });
  outer.appendChild(inner);
  el.appendChild(outer);
}

function renderStopMarker(el: HTMLDivElement, spec: MapMarkerSpec) {
  const defaultColour =
    spec.kind === "pickup" ? "#16a34a" : spec.kind === "destination" ? "#dc2626" : "#ffffff";
  const colour = safeHexColour(spec.colour, defaultColour);
  const isIntermediate = spec.kind === "intermediate";
  el.style.cssText = "display:flex;align-items:center;justify-content:center;cursor:pointer;";
  el.replaceChildren();
  const bubble = makeDiv({
    width: isIntermediate ? "28px" : "32px",
    height: isIntermediate ? "28px" : "32px",
    borderRadius: "50%",
    background: isIntermediate ? "#ffffff" : colour,
    color: isIntermediate ? "#1f2937" : "#ffffff",
    border: isIntermediate ? `3px solid ${safeHexColour(spec.colour, AMBER)}` : "3px solid #ffffff",
    boxShadow: spec.selected
      ? "0 0 0 4px rgba(249,115,22,0.45), 0 2px 6px rgba(15,23,42,0.35)"
      : "0 2px 6px rgba(15,23,42,0.35)",
    fontSize: "13px",
    fontWeight: "700",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    boxSizing: "border-box",
    lineHeight: "1",
  });
  bubble.textContent = spec.label ?? (spec.kind === "pickup" ? "A" : spec.kind === "destination" ? "B" : "•");
  el.appendChild(bubble);
}

export function renderMarkerElement(el: HTMLDivElement, spec: MapMarkerSpec) {
  el.dataset.markerId = spec.id;
  el.dataset.markerKind = spec.kind;
  el.title = spec.title ?? "";
  el.setAttribute("role", "button");
  el.setAttribute("aria-label", spec.title ?? spec.kind);
  el.onclick = spec.onClick
    ? (event) => {
        event.stopPropagation();
        spec.onClick?.();
      }
    : null;
  el.style.pointerEvents = spec.onClick ? "auto" : "none";

  switch (spec.kind) {
    case "driver":
      renderDriverPin(el, spec, false);
      break;
    case "vehicle":
      renderDriverPin(el, spec, true);
      break;
    case "passenger":
      renderPersonDot(el, "#2563eb");
      break;
    case "me":
      renderPersonDot(el, AMBER);
      break;
    default:
      renderStopMarker(el, spec);
      break;
  }
}

export function createMarkerElement(spec: MapMarkerSpec): HTMLDivElement {
  const el = document.createElement("div");
  renderMarkerElement(el, spec);
  return el;
}

export function markerAnchor(kind: MapMarkerSpec["kind"]): "bottom" | "center" {
  return kind === "passenger" || kind === "me" ? "center" : kind === "driver" || kind === "vehicle" || kind === "pickup" || kind === "intermediate" || kind === "destination" ? "bottom" : "center";
}
