/** Shared pieces of the integration connect pages (Nuki, SES Hospedajes, UniFi Access). */
import type { ReactNode } from "react";
import { IconAlertTriangle } from "@tabler/icons-react";
import classes from "./connect.module.css";

export { classes as connectClasses };

export function Step({ n, title, children }: { n: number; title: string; children?: ReactNode }) {
  return (
    <li className={classes.step}>
      <span className={classes.stepNumber} aria-hidden="true">
        {n}
      </span>
      <div className={classes.stepBody}>
        <h3 className={classes.stepTitle}>{title}</h3>
        {children}
      </div>
    </li>
  );
}

/** A form field: label, input, then a soft warning (a likely mix-up) or else the hint. */
export function Field({
  id,
  label,
  hint,
  warning,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  warning?: string | null;
  children: ReactNode;
}) {
  return (
    <div className={classes.field}>
      <label className={classes.label} htmlFor={id}>
        {label}
      </label>
      {children}
      {warning ? (
        <p className={classes.fieldWarning}>
          <IconAlertTriangle size={14} stroke={2} />
          {warning}
        </p>
      ) : (
        hint && <p className={classes.fieldHint}>{hint}</p>
      )}
    </div>
  );
}
