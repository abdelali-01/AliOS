"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { buddyGoTo, faceReact } from "@/lib/face";
import { registerSpot } from "./registry";

/**
 * A place the buddy can travel to (a header, a card, the focus stage).
 * It reserves its size so nothing moves when the buddy lands.
 */
export function BuddySpot({ id, size = 48, className = "" }: { id: string; size?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => (ref.current ? registerSpot(id, ref.current) : undefined), [id]);
  return <span ref={ref} aria-hidden="true" data-buddy-spot={id} className={`inline-block shrink-0 ${className}`} style={{ width: size, height: size }} />;
}

/** Send the buddy to a spot when this mounts; with stay "page" it returns when the spot goes away. */
export function BuddyVisit({ spot, stay = "page", delay = 0 }: { spot: string; stay?: number | "page" | "session"; delay?: number }) {
  useEffect(() => {
    const t = window.setTimeout(() => buddyGoTo(spot, { stay }), delay);
    return () => clearTimeout(t);
  }, [spot, stay, delay]);
  return null;
}

/** The first visit of the day to this page: the buddy hops over and says hello (once a day, decided by the buddy). */
export function BuddyGreet({ spot }: { spot: string }) {
  useEffect(() => {
    const t = window.setTimeout(() => window.dispatchEvent(new CustomEvent("alios:buddy-greet", { detail: { spot } })), 900);
    return () => clearTimeout(t);
  }, [spot]);
  return null;
}

/** A cleared list: the buddy comes to celebrate, once per page visit. */
export function BuddyCelebrate({ spot }: { spot: string }) {
  useEffect(() => {
    const t = window.setTimeout(() => faceReact("won", { spot, streak: 5 }), 700);
    return () => clearTimeout(t);
  }, [spot]);
  return null;
}

/** Tells the buddy the page changed (a small hop and a glance). Lives once in the app shell. */
export function BuddyRoute() {
  const path = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.dispatchEvent(new Event("alios:buddy-route"));
  }, [path]);
  return null;
}
