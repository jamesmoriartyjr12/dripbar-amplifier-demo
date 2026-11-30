"use client";

import Image from "next/image";
import { useEffect, useReducer, useRef, useSyncExternalStore } from "react";
import { distanceKm, locationById, nearestLocation } from "@/lib/demo/locations";
import { firstNameFromParam, initialState, reducer, scenarioFromParam } from "@/lib/demo/state";
import { DEFAULT_ORB, OrbProvider, orbFromParam, type OrbVariant } from "./orbs";
import { EmergencyStop, Landing, MedicalStop, Safety } from "./screens/Entry";
import { Capture, Consent, Intake } from "./screens/Voice";
import { Booked, Booking, Questions, Recommended } from "./screens/Results";

const KEY_STORAGE = "dripbar-demo-presenter-key";

/**
 * Demo switches live in the URL so nothing presenter-facing shows up for customers:
 * ?scenario=fatigue|dehydration|stress|anxiety|mood-disruption|unsuitable|timeout|typed
 * ?live=1 offers real recording when the server has Amplifier credentials and presenter access.
 * ?name=<first name> personalizes the greeting (sanitized; "Hi there" without it).
 * ?loc=<location id> pins the clinic (otherwise browser geolocation picks the nearest, else the default).
 * ?orb=1..4 picks the orb design.
 */
export function DemoApp() {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  const firstRender = useRef(true);
  const orb = useSyncExternalStore<OrbVariant>(
    noSubscribe,
    () => orbFromParam(new URLSearchParams(window.location.search).get("orb")) ?? DEFAULT_ORB,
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
            distanceKm: distanceKm(coords.latitude, coords.longitude, nearest.lat, nearest.lng),
          });
        },
        () => undefined,
        { maximumAge: 60 * 60 * 1000, timeout: 10000 },
      );
    }

    const key = url.searchParams.get("key");
    if (key !== null) {
      sessionStorage.setItem(KEY_STORAGE, key);
      url.searchParams.delete("key");
      window.history.replaceState(null, "", url);
    }
    const presenterKey = key ?? sessionStorage.getItem(KEY_STORAGE) ?? "";
    if (presenterKey) dispatch({ type: "setPresenterKey", key: presenterKey });

    if (url.searchParams.get("live") === "1") {
      fetch("/api/amplifier/status", {
        cache: "no-store",
        headers: presenterKey ? { "x-presenter-key": presenterKey } : {},
      })
        .then((response) => response.json())
        .then((status: { configured?: boolean; presenterAccess?: boolean }) => {
          if (status.configured && status.presenterAccess) dispatch({ type: "setLiveEnabled", enabled: true });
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
    case "intake":
      screen = <Intake {...props} />;
      break;
    case "consent":
      screen = <Consent {...props} />;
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
        {state.step === "capture" ? null : (
          <header className="topbar">
            <Image
              className="logo"
              src="/brand/dripbar-logo.svg"
              alt="The DRIPBaR Vitamin Therapy"
              width={62}
              height={50}
              priority
            />
          </header>
        )}
        <OrbProvider variant={orb}>
          <main key={state.step} className="main">
            {screen}
          </main>
        </OrbProvider>
        {state.step === "landing" || state.step === "capture" ? null : (
          <footer className="footnote">
            <button type="button" className="link-btn" onClick={() => dispatch({ type: "reset" })}>
              Restart
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}

const noSubscribe = () => () => undefined;
