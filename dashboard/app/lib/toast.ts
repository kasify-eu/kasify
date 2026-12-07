import { createElement, type ReactElement } from "react";
import toast from "react-hot-toast";
import { IconAlertTriangle, IconCheck, IconInfoCircle, IconX } from "@tabler/icons-react";

// White card with a tinted icon badge, in the style of the booking modal.
const baseStyle = {
  background: "#fff",
  color: "#0f172a",
  border: "1px solid #e7e9f2",
  borderRadius: "14px",
  padding: "10px 16px 10px 10px",
  marginRight: "8px",
  maxWidth: "420px",
  fontSize: "14px",
  fontWeight: 500,
  lineHeight: 1.35,
  boxShadow: "0 12px 32px -8px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.06)",
};

// A .ts file (no JSX) so the module path stays the same for every importer.
function badge(icon: ReactElement, background: string, color: string) {
  const style = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    width: 30,
    height: 30,
    borderRadius: 999,
    background,
    color,
  };
  return createElement("span", { style }, icon);
}

function show(message: string, icon: ReactElement, accent: string) {
  toast(message, {
    icon,
    style: { ...baseStyle, borderLeft: `4px solid ${accent}` },
  });
}

export function showSuccessToast(message: string) {
  show(message, badge(createElement(IconCheck, { size: 17, stroke: 2.6 }), "#d1fae5", "#047857"), "#10b981");
}

export function showErrorToast(message: string) {
  show(message, badge(createElement(IconX, { size: 17, stroke: 2.6 }), "#fee2e2", "#b91c1c"), "#ef4444");
}

export function showInfoToast(message: string) {
  show(message, badge(createElement(IconInfoCircle, { size: 18, stroke: 2.2 }), "#e0e7ff", "#4338ca"), "#4f46e5");
}

export function showWarningToast(message: string) {
  show(message, badge(createElement(IconAlertTriangle, { size: 17, stroke: 2.2 }), "#fef3c7", "#b45309"), "#f59e0b");
}
