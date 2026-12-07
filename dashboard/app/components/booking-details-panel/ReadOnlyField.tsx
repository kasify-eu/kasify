import type { ReactNode } from "react";
import { IconLock } from "@tabler/icons-react";
import shared from "~/components/details-drawer/details-drawer.module.css";
import local from "./booking-details-panel.module.css";

const classes = { ...shared, ...local };

/** A value the user can't change, drawn like a field (same label spacing and box) but flat and muted. */
export function ReadOnlyField({
  label,
  children,
  mono = false,
  multiline = false,
  locked = true,
}: {
  label: string;
  children: ReactNode;
  mono?: boolean;
  multiline?: boolean;
  /** Shows a small lock on the right; off when the box holds its own action (e.g. copy). */
  locked?: boolean;
}) {
  return (
    <div className={classes.field}>
      <span className={classes.fieldLabel}>{label}</span>
      <div
        className={classes.readValue}
        data-mono={mono || undefined}
        data-multiline={multiline || undefined}
      >
        {locked ? <span className={classes.readValueText}>{children}</span> : children}
        {locked && <IconLock size={14} stroke={2} className={classes.readLock} aria-hidden />}
      </div>
    </div>
  );
}
