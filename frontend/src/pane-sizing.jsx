import React, { useEffect, useRef, useState } from "react";

const storageKey = "mailpilot-pane-widths";
const initial = { sidebar: 192, list: 320, smart: 300 };
const minimum = { sidebar: 128, list: 176, reader: 260, smart: 208 };
const gap = 8;

function savedWidths() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
    return Object.fromEntries(Object.entries(initial).map(([key, fallback]) => [
      key, Number.isFinite(saved[key]) ? Math.max(minimum[key], saved[key]) : fallback,
    ]));
  } catch {
    return initial;
  }
}

export function usePaneSizing() {
  const [preferred, setPreferred] = useState(savedWidths);
  const [viewport, setViewport] = useState(() => window.innerWidth);
  useEffect(() => {
    const update = () => setViewport(window.innerWidth);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(preferred)); } catch {}
  }, [preferred]);

  const allPanes = viewport >= 1151;
  const keys = allPanes ? ["sidebar", "list", "smart"] : ["sidebar", "list"];
  const available = viewport - gap * keys.length - minimum.reader;
  const baseline = keys.reduce((sum, key) => sum + minimum[key], 0);
  const requested = keys.reduce((sum, key) => sum + preferred[key] - minimum[key], 0);
  const scale = requested ? Math.min(1, Math.max(0, (available - baseline) / requested)) : 1;
  const widths = { ...preferred };
  for (const key of keys) widths[key] = minimum[key] + Math.floor((preferred[key] - minimum[key]) * scale);
  const reader = Math.max(minimum.reader, available + minimum.reader - keys.reduce((sum, key) => sum + widths[key], 0));
  const bounds = {
    sidebar: { min: minimum.sidebar - widths.sidebar, max: widths.list - minimum.list },
    list: { min: minimum.list - widths.list, max: reader - minimum.reader },
    smart: { min: minimum.reader - reader, max: widths.smart - minimum.smart },
  };
  function move(key, delta, from = widths, limits = bounds[key]) {
    const shift = Math.round(Math.max(limits.min, Math.min(limits.max, delta)));
    if (!shift && from === widths) return;
    setPreferred(previous => ({
      ...previous,
      sidebar: from.sidebar,
      list: from.list,
      ...(allPanes && { smart: from.smart }),
      ...(key === "sidebar" ? { sidebar: from.sidebar + shift, list: from.list - shift }
        : key === "list" ? { list: from.list + shift }
        : { smart: from.smart - shift }),
    }));
  }
  return {
    style: { "--sidebar-width": widths.sidebar + "px", "--list-width": widths.list + "px", "--smart-width": widths.smart + "px" },
    handle: key => ({ pane: key, width: widths[key], widths, limits: bounds[key], move }),
  };
}

const descriptions = {
  sidebar: "Resize navigation and mail list",
  list: "Resize mail list and reader",
  smart: "Resize reader and smart panel",
};

export function PaneDivider({ pane, width, widths, limits, move }) {
  const drag = useRef(null);
  const [active, setActive] = useState(false);
  const direction = pane === "smart" ? -1 : 1;
  const controls = { sidebar: "navigation-pane", list: "message-list-pane", smart: "smart-mail-pane" };
  function stop(event) {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = null;
    setActive(false);
  }
  return <div
    className={`pane-divider pane-divider--${pane}${active ? " pane-divider--active" : ""}`}
    role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label={descriptions[pane]} aria-controls={controls[pane]}
    aria-valuenow={width}
    aria-valuemin={width + (direction === 1 ? limits.min : -limits.max)}
    aria-valuemax={width + (direction === 1 ? limits.max : -limits.min)}
    aria-valuetext={width + " pixels"}
    onPointerDown={event => {
      if (event.button !== 0 || drag.current) return;
      drag.current = { pointer: event.pointerId, x: event.clientX, widths, limits };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.focus();
      setActive(true);
      event.preventDefault();
    }}
    onPointerMove={event => {
      const start = drag.current;
      if (start?.pointer === event.pointerId) move(pane, event.clientX - start.x, start.widths, start.limits);
    }}
    onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
    onKeyDown={event => {
      const moves = { ArrowLeft: -16, ArrowRight: 16, Home: limits.min, End: limits.max };
      if (!Object.hasOwn(moves, event.key)) return;
      event.preventDefault();
      move(pane, moves[event.key]);
    }}
  />;
}
