"use client";

import { useEffect, useState } from "react";

export type ToastMessage = { type: "success" | "error"; text: string };

interface ToastProps {
  message: ToastMessage | null;
  onDismiss: () => void;
  durationMs?: number;
}

// Fixed-position dialog that auto-fades out after `durationMs`, used for
// "fire and forget" confirmations that should not block navigation (e.g.
// the user is sent to another tab right as the message appears).
export function Toast({ message, onDismiss, durationMs = 5000 }: ToastProps) {
  // Visible until the fade timer marks this exact message as faded - a new
  // message object is visible again without resetting state in the effect.
  const [fadedMessage, setFadedMessage] = useState<ToastMessage | null>(null);
  const visible = message !== null && fadedMessage !== message;

  useEffect(() => {
    if (!message) return;
    const fadeTimer = setTimeout(() => setFadedMessage(message), Math.max(0, durationMs - 300));
    const dismissTimer = setTimeout(onDismiss, durationMs);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(dismissTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message]);

  if (!message) return null;

  return (
    <div
      role="status"
      className={`fixed inset-x-4 bottom-6 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm font-medium shadow-lg transition-opacity duration-300 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 ${
        visible ? "opacity-100" : "opacity-0"
      } ${
        message.type === "success"
          ? "border-accent/30 bg-accent-soft text-accent"
          : "border-danger/30 bg-danger-soft text-danger"
      }`}
    >
      <span>{message.text}</span>
      <button
        type="button"
        onClick={onDismiss}
        className="shrink-0 text-xs text-current/70 hover:text-current"
        aria-label="Dismiss"
        title="Dismiss notification"
      >
        ✕
      </button>
    </div>
  );
}
