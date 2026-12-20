import { useSyncExternalStore, type ReactNode } from "react";
import type { Notices } from "@/core/notices";
import { Button } from "./button";

interface MessageProps {
  tone: "success" | "danger";
  children: ReactNode;
}

export function Message({ tone, children }: MessageProps) {
  const isDanger = tone === "danger";
  return (
    <div
      role={isDanger ? "alert" : "status"}
      className={`notice notice-plain ${isDanger ? "notice-danger" : ""}`}
    >
      <p>{children}</p>
    </div>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="state" role="status">
      <p className="quiet">{label}</p>
    </div>
  );
}

interface FailureProps {
  message: string;
  onRetry: () => void;
}

export function Failure({ message, onRetry }: FailureProps) {
  return (
    <div className="state" role="alert">
      <p>{message}</p>
      <Button variant="quiet" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

export function Toasts({ notices }: { notices: Notices }) {
  const items = useSyncExternalStore(notices.subscribe, notices.list);
  return (
    <div className="toasts" role="status">
      {items.map(({ id, tone, text }) => (
        <div
          key={id}
          className={`notice ${tone === "danger" ? "notice-danger" : ""}`}
        >
          <p>{text}</p>
          <button
            type="button"
            className="close"
            aria-label="Close message"
            onClick={() => {
              notices.dismiss(id);
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
