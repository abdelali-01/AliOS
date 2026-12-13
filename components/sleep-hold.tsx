"use client";

import { useEffect } from "react";
import { faceHold } from "@/lib/face";

/** While mounted, the companion face sleeps: nothing is due, everything's handled. */
export function SleepHold() {
  useEffect(() => {
    faceHold("sleep", true);
    return () => faceHold("sleep", false);
  }, []);
  return null;
}
