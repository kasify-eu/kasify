import { IconAlertTriangle, IconRefresh } from "@tabler/icons-react";
import type { ReactNode } from "react";
import classes from "./index.module.css";

type ErrorMessageProps = {
  title?: string;
  message: string;
  children?: ReactNode;
  mb?: string | number;
};

/** Inline error banner, for a problem inside a page that still works (bad credentials, unreachable device…). */
export function ErrorMessage({ title, message, children, mb = 24 }: ErrorMessageProps) {
  return (
    <div className={`${classes.root} ${classes.banner}`} style={{ marginBottom: mb }} role="alert">
      <span className={classes.bannerIcon} aria-hidden="true">
        <IconAlertTriangle size={20} stroke={1.9} />
      </span>
      <div className={classes.bannerBody}>
        {title && <p className={classes.bannerTitle}>{title}</p>}
        <p className={classes.bannerText}>{message}</p>
        {children && <div className={classes.bannerExtra}>{children}</div>}
      </div>
    </div>
  );
}

type PageErrorProps = {
  title: string;
  message: string;
  /** Usually "Retry": reloads the page data. `busy` spins the icon while it runs. */
  action?: { label: string; onClick: () => void; busy?: boolean };
};

/** Whole-page error state, for when the page could not load at all. Same shape as the list-kit empty state. */
export function PageError({ title, message, action }: PageErrorProps) {
  return (
    <section className={`${classes.root} ${classes.page}`} role="alert">
      <span className={classes.pageIcon} aria-hidden="true">
        <IconAlertTriangle size={26} stroke={1.75} />
      </span>
      <h2 className={classes.pageTitle}>{title}</h2>
      <p className={classes.pageText}>{message}</p>
      {action && (
        <div className={classes.pageActions}>
          <button type="button" className={classes.button} onClick={action.onClick} disabled={action.busy}>
            <IconRefresh size={18} stroke={2.25} className={action.busy ? classes.spinning : undefined} />
            {action.label}
          </button>
        </div>
      )}
    </section>
  );
}
