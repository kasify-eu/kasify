import type { ReactNode } from "react";
import { IconArrowLeft, IconArrowRight } from "@tabler/icons-react";
import classes from "./guest-details-drawer.module.css";

interface GuestContextStripProps {
  /** Where the guest belongs, e.g. "Casa del Olivo · 6 → 9 Dec". */
  children: ReactNode;
  actionLabel: string;
  onAction: () => void;
  /** "back" puts the action first, as a way back to the booking underneath. */
  direction?: "back" | "forward";
}

/** Strip under the guest modal header that ties the guest to their booking. */
export function GuestContextStrip({
  children,
  actionLabel,
  onAction,
  direction = "forward",
}: GuestContextStripProps) {
  const action = (
    <button type="button" className={classes.contextLink} onClick={onAction}>
      {direction === "back" && <IconArrowLeft size={15} stroke={2.2} />}
      {actionLabel}
      {direction === "forward" && <IconArrowRight size={15} stroke={2.2} />}
    </button>
  );
  return (
    <>
      {direction === "back" && action}
      <span className={classes.contextMain}>{children}</span>
      {direction === "forward" && action}
    </>
  );
}
