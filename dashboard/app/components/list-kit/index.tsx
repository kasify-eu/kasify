/**
 * list-kit — building blocks for the Reservas and Tareas lists:
 *
 *  <ListPage>         page column
 *  <ListHeader>       eyebrow, title, summary and the "new" action (round buttons on phones)
 *  <SearchPill>, <PillMenu> (status, period, property… selects), <ViewToggle>
 *  <ListGroup>        a time group: header + white card holding rows
 *  <ListRow>          clickable row: <DateTile> | main | side | hover actions
 *  <StatusPill>, <PropertyTag>, <RowAction>, <ListEmpty>
 */
import { Menu } from "@mantine/core";
import { IconCheck, IconChevronDown, IconLayoutList, IconPlus, IconSearch, IconTable } from "@tabler/icons-react";
import type { Dayjs } from "dayjs";
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router";
import classes from "./index.module.css";

export { classes as listClasses };

/** `actionsWidth`: width of the hover-actions column, so rows line up whatever actions they show. */
export function ListPage({ children, actionsWidth }: { children: ReactNode; actionsWidth?: number }) {
  const style = actionsWidth ? ({ "--row-actions": `${actionsWidth}px` } as CSSProperties) : undefined;
  return (
    <div className={classes.page} style={style}>
      {children}
    </div>
  );
}

/* ── Header ─────────────────────────────────────────── */

interface ListHeaderProps {
  eyebrow?: string;
  title: string;
  summary?: string;
  /** The page's main action: a link (`to`) or a button (`onClick`, e.g. to open a modal). */
  action?: { label: string; to?: string; onClick?: () => void };
  /** A secondary action shown before the main one (white pill; round icon button on phones). */
  secondaryAction?: { label: string; icon: ReactNode; onClick: () => void };
  /** Phones: a round search button in the header. */
  onSearchClick?: () => void;
  searchLabel?: string;
}

export function ListHeader({
  eyebrow,
  title,
  summary,
  action,
  secondaryAction,
  onSearchClick,
  searchLabel,
}: ListHeaderProps) {
  return (
    <header className={classes.header}>
      <div className={classes.headerText}>
        {eyebrow && <p className={classes.eyebrow}>{eyebrow}</p>}
        <h1 className={classes.title}>{title}</h1>
        {/* Always rendered, so every header is as tall as one with a summary and titles line up across pages. */}
        <p className={classes.summary} aria-hidden={summary ? undefined : true}>
          {summary || "\u00a0"}
        </p>
      </div>
      <div className={classes.headerActions}>
        {onSearchClick && (
          <button type="button" className={classes.roundButton} onClick={onSearchClick} aria-label={searchLabel}>
            <IconSearch size={18} stroke={2} />
          </button>
        )}
        {secondaryAction && (
          <>
            <button
              type="button"
              className={classes.roundButton}
              aria-label={secondaryAction.label}
              onClick={secondaryAction.onClick}
            >
              {secondaryAction.icon}
            </button>
            <button type="button" className={classes.secondaryButton} onClick={secondaryAction.onClick}>
              {secondaryAction.icon}
              {secondaryAction.label}
            </button>
          </>
        )}
        {action && (action.onClick || !action.to) ? (
          <>
            <button type="button" className={classes.roundButton} data-variant="primary" aria-label={action.label} onClick={action.onClick}>
              <IconPlus size={20} stroke={2.25} />
            </button>
            <button type="button" className={classes.primaryButton} onClick={action.onClick}>
              <IconPlus size={18} stroke={2.25} />
              {action.label}
            </button>
          </>
        ) : action?.to ? (
          <>
            <Link to={action.to} className={classes.roundButton} data-variant="primary" aria-label={action.label}>
              <IconPlus size={20} stroke={2.25} />
            </Link>
            <Link to={action.to} className={classes.primaryButton}>
              <IconPlus size={18} stroke={2.25} />
              {action.label}
            </Link>
          </>
        ) : null}
      </div>
    </header>
  );
}

/* ── Filters ────────────────────────────────────────── */

export function SearchPill({
  value,
  onChange,
  placeholder,
  inputRef,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  inputRef?: React.Ref<HTMLInputElement>;
  className?: string;
}) {
  return (
    <label className={className ? `${classes.search} ${className}` : classes.search}>
      <IconSearch size={16} stroke={2} />
      <input
        ref={inputRef}
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => onChange(e.currentTarget.value)}
      />
    </label>
  );
}

export interface PillOption {
  value: string;
  label: string;
  /** Shown as a small badge, e.g. the number of bookings behind a status. */
  count?: number | null;
  /** A colour dot before the label (properties). */
  color?: string;
  /** An icon before the label (e.g. the list view). */
  icon?: ReactNode;
}

function OptionDecor({ option, part }: { option: PillOption; part: "before" | "after" }) {
  if (part === "before") {
    if (option.icon) return <>{option.icon}</>;
    return option.color ? <span className={classes.dot} style={{ background: option.color }} /> : null;
  }
  return option.count != null ? <span className={classes.pillCount}>{option.count}</span> : null;
}

/** A pill button with a dropdown of options. `active` tints it when it narrows the list. */
export function PillMenu({
  label,
  value,
  options,
  onChange,
  icon,
  active = false,
  className,
  compact = false,
}: {
  label: string;
  value: string;
  options: PillOption[];
  onChange: (value: string) => void;
  icon?: ReactNode;
  active?: boolean;
  className?: string;
  /** Below ~1100px show only the icon (the label stays as aria-label and tooltip). */
  compact?: boolean;
}) {
  const selected = options.find((o) => o.value === value);
  const current = selected?.label ?? label;
  return (
    <Menu position="bottom-start" radius="md" shadow="md" offset={6} withinPortal>
      <Menu.Target>
        <button
          type="button"
          className={`${classes.pill} ${className ?? ""}`}
          data-active={active || undefined}
          aria-label={`${label}: ${current}`}
          title={compact ? `${label}: ${current}` : undefined}
        >
          {icon}
          {selected && <OptionDecor option={selected} part="before" />}
          <span className={compact ? `${classes.pillLabel} ${classes.pillLabelCompact}` : classes.pillLabel}>{current}</span>
          {selected && <OptionDecor option={selected} part="after" />}
          <IconChevronDown size={14} stroke={2} />
        </button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>{label}</Menu.Label>
        {options.map((option) => (
          <Menu.Item
            key={option.value}
            onClick={() => onChange(option.value)}
            leftSection={option.color || option.icon ? <OptionDecor option={option} part="before" /> : undefined}
            rightSection={
              <span className={classes.menuRight}>
                <OptionDecor option={option} part="after" />
                {option.value === value ? <IconCheck size={14} stroke={2.5} color="#4F46E5" /> : <span className={classes.checkSpace} />}
              </span>
            }
          >
            {option.label}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}

export type ListView = "rows" | "table";

/** The Filas/Tabla view switch, as a select like the other filters. Hidden on phones (always rows). */
export function ViewToggle({
  value,
  onChange,
  rowsLabel,
  tableLabel,
  label,
}: {
  value: ListView;
  onChange: (view: ListView) => void;
  rowsLabel: string;
  tableLabel: string;
  label: string;
}) {
  return (
    <PillMenu
      label={label}
      value={value}
      options={[
        { value: "rows", label: rowsLabel, icon: <IconLayoutList size={15} stroke={2} /> },
        { value: "table", label: tableLabel, icon: <IconTable size={15} stroke={2} /> },
      ]}
      onChange={(view) => onChange(view as ListView)}
      className={classes.hideOnPhone}
      compact
    />
  );
}

/* ── Groups and rows ────────────────────────────────── */

export function ListGroup({
  title,
  range,
  count,
  tone,
  children,
}: {
  title: string;
  range?: string;
  count: string;
  tone?: "accent" | "warning";
  children: ReactNode;
}) {
  return (
    <section className={classes.group} data-tone={tone}>
      <div className={classes.groupHead}>
        <span className={classes.groupLabel}>
          <span className={classes.groupTitle}>{title}</span>
          {range && <span className={classes.groupRange}>{range}</span>}
        </span>
        <span className={classes.groupCount}>{count}</span>
      </div>
      <div className={classes.card}>
        <ol className={classes.rows}>{children}</ol>
      </div>
    </section>
  );
}

export function ListRow({
  onOpen,
  muted,
  label,
  children,
}: {
  onOpen: () => void;
  muted?: boolean;
  label?: string;
  children: ReactNode;
}) {
  return (
    <li
      className={classes.row}
      data-muted={muted || undefined}
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      {children}
    </li>
  );
}

export function DateTile({ date, tone, lang }: { date: Dayjs; tone?: "accent" | "warning"; lang: string }) {
  const d = date.locale(lang);
  return (
    <span className={classes.tile} data-tone={tone}>
      <span className={classes.tileMonth}>{d.format("MMM").replace(".", "")}</span>
      <span className={classes.tileDay}>{d.format("D")}</span>
      <span className={classes.tileWeekday}>{d.format("ddd").replace(".", "")}</span>
    </span>
  );
}

export type StatusTone = "neutral" | "accent" | "success" | "warning" | "danger";

export function StatusPill({
  tone = "neutral",
  size,
  icon,
  children,
}: {
  tone?: StatusTone;
  size?: "sm";
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <span className={classes.status} data-tone={tone === "neutral" ? undefined : tone} data-size={size}>
      {icon}
      {children}
    </span>
  );
}

export function PropertyTag({ name, color }: { name: string; color: string }) {
  return (
    <span className={classes.propertyTag}>
      <span className={classes.dot} style={{ background: color }} />
      {name}
    </span>
  );
}

export function RowAction({
  children,
  onClick,
  disabled,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      className={classes.action}
      disabled={disabled}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
    >
      {children}
    </button>
  );
}

export function ListEmpty({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  action?: { label: string; to: string };
}) {
  return (
    <section className={classes.empty}>
      <span className={classes.emptyIcon} aria-hidden="true">
        {icon}
      </span>
      <h2 className={classes.emptyTitle}>{title}</h2>
      <p className={classes.emptyText}>{text}</p>
      {action && (
        <div className={classes.emptyActions}>
          <Link to={action.to} className={classes.primaryButton} style={{ display: "inline-flex" }}>
            <IconPlus size={18} stroke={2.25} />
            {action.label}
          </Link>
        </div>
      )}
    </section>
  );
}
