"use client";

import { useEffect, useReducer, useRef, useSyncExternalStore } from "react";
import {
  distanceKm,
  locationById,
  nearestLocation,
} from "@/lib/demo/locations";
import {
  firstNameFromParam,
  initialState,
  reducer,
  scenarioFromParam,
} from "@/lib/demo/state";
import {
  DEFAULT_ORB,
  OrbProvider,
  orbFromParam,
  type OrbVariant,
} from "./orbs";
import { Cart } from "./Cart";
import { EmergencyStop, Landing, MedicalStop, Safety } from "./screens/Entry";
import { Capture } from "./screens/Voice";
import { Booked, Booking, Questions, Recommended } from "./screens/Results";

const KEY_STORAGE = "dripbar-demo-access-key";

/**
 * Demo switches live in the URL so nothing presenter-facing shows up for customers:
 * ?scenario=fatigue|dehydration|stress|anxiety|mood-disruption|unsuitable|timeout|typed
 * Live Amplifier analysis needs the shared link's access key (`/#key=…`), kept on this device afterwards;
 * ?live=0 keeps demo mode, and `#key=` with no value forgets the key.
 * ?name=<first name> personalizes the greeting (sanitized; "Hi there" without it).
 * ?loc=<location id> pins the clinic (otherwise browser geolocation picks the nearest, else the default).
 * ?orb=1..4 picks the orb design.
 */
export function DemoApp() {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  const firstRender = useRef(true);
  const orb = useSyncExternalStore<OrbVariant>(
    noSubscribe,
    () =>
      orbFromParam(new URLSearchParams(window.location.search).get("orb")) ??
      DEFAULT_ORB,
    () => DEFAULT_ORB,
  );

  useEffect(() => {
    const url = new URL(window.location.href);
    const scenario = scenarioFromParam(url.searchParams.get("scenario"));
    if (scenario) dispatch({ type: "setScenario", scenario });

    const firstName = firstNameFromParam(url.searchParams.get("name"));
    if (firstName) dispatch({ type: "setName", firstName });

    const pinned = locationById(url.searchParams.get("loc"));
    if (pinned) {
      dispatch({ type: "setLocation", locationId: pinned.id });
    } else if ("geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          const nearest = nearestLocation(coords.latitude, coords.longitude);
          dispatch({
            type: "setLocation",
            locationId: nearest.id,
            distanceKm: distanceKm(
              coords.latitude,
              coords.longitude,
              nearest.lat,
              nearest.lng,
            ),
          });
        },
        () => undefined,
        { maximumAge: 60 * 60 * 1000, timeout: 10000 },
      );
    }

    // The key travels in the fragment, which browsers never send to servers or in Referer headers.
    const key = new URLSearchParams(url.hash.slice(1)).get("key");
    if (key !== null) {
      try {
        if (key) localStorage.setItem(KEY_STORAGE, key);
        else localStorage.removeItem(KEY_STORAGE);
      } catch {}
      url.hash = "";
      window.history.replaceState(null, "", url);
    }
    let accessKey = key ?? "";
    try {
      accessKey ||= localStorage.getItem(KEY_STORAGE) ?? "";
    } catch {}
    if (accessKey) dispatch({ type: "setAccessKey", key: accessKey });

    if (accessKey && url.searchParams.get("live") !== "0") {
      fetch("/api/amplifier/status", {
        cache: "no-store",
        headers: { "x-demo-key": accessKey },
      })
        .then((response) => response.json())
        .then((status: { live?: boolean }) => {
          if (status.live === true)
            dispatch({ type: "setLiveEnabled", enabled: true });
        })
        .catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
  }, [state.step]);

  const props = { state, dispatch };
  let screen;
  switch (state.step) {
    case "landing":
      screen = <Landing {...props} />;
      break;
    case "safety":
      screen = <Safety {...props} />;
      break;
    case "emergency":
      screen = <EmergencyStop {...props} />;
      break;
    case "medical":
      screen = <MedicalStop {...props} />;
      break;
    case "capture":
      screen = <Capture {...props} />;
      break;
    case "questions":
      screen = <Questions {...props} />;
      break;
    case "recommended":
      screen = <Recommended {...props} />;
      break;
    case "confirm":
      screen = <Booking {...props} />;
      break;
    case "booked":
      screen = <Booked {...props} />;
      break;
  }

  return (
    <div className="stage" data-step={state.step}>
      <div className="device">
        <Cart state={state} dispatch={dispatch} />
        <OrbProvider variant={orb}>
          <main key={state.step} className="main">
            {screen}
          </main>
        </OrbProvider>
      </div>
    </div>
  );
}

const noSubscribe = () => () => undefined;
