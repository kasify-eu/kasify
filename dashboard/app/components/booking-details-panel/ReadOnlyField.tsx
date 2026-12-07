import type { ReactNode } from "react";
import shared from "~/components/details-drawer/details-drawer.module.css";
import local from "./booking-details-panel.module.css";

const classes = { ...shared, ...local };

/** A value the user can't change, drawn like a field (same label spacing and box) but flat and muted. */
export function ReadOnlyField({
  label,
  children,
  mono = false,
  multiline = false,
}: {
  label: string;
  children: ReactNode;
  mono?: boolean;
  multiline?: boolean;
}) {
  return (
    <div className={classes.field}>
      <span className={classes.fieldLabel}>{label}</span>
      <div
        className={classes.readValue}
        data-mono={mono || undefined}
        data-multiline={multiline || undefined}
      >
        {children}
      </div>
    </div>
  );
}
