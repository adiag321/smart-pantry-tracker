"use client";

import { useEffect, useState } from "react";

interface LoadingMessagesProps {
  messages: string[];
  intervalMs?: number;
  className?: string;
}

const DEFAULT_CLASSNAME = "mb-4 flex items-center gap-2.5 text-sm font-medium text-muted";

// For centering on top of a dimmed/blurred skeleton: pass as `className`.
export const LOADING_MESSAGES_OVERLAY_CLASSNAME =
  "flex items-center gap-2.5 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-medium text-muted shadow-lg";

// Rotates through `messages` every `intervalMs`, looping indefinitely for as
// long as the parent keeps rendering this (i.e. until the real data loads).
export function LoadingMessages({ messages, intervalMs = 2000, className }: LoadingMessagesProps) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (messages.length <= 1) return;
    const timer = setInterval(() => {
      setIndex((i) => (i + 1) % messages.length);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [messages, intervalMs]);

  return (
    <div className={className ?? DEFAULT_CLASSNAME}>
      <svg
        className="h-4 w-4 shrink-0 animate-spin text-accent"
        viewBox="0 0 24 24"
        fill="none"
      >
        <circle
          cx="12"
          cy="12"
          r="10"
          stroke="currentColor"
          strokeWidth="3"
          className="opacity-25"
        />
        <path
          d="M22 12a10 10 0 0 1-10 10"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      <span>{messages[index % messages.length]}</span>
    </div>
  );
}
