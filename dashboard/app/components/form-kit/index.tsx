/**
 * Form kit — building blocks for the dashboard's create/edit forms.
 *
 *  <FormCard onSubmit|method>     page-level form: stacks the sections, max width
 *    <FormSection icon title …>   white card with an indigo icon header
 *    <ChoiceGroup …>              pill choices (radio group) with optional icons
 *    <ChannelConnectCard …>       collapsible "connect a channel" row (iCal etc.)
 *    <StickyFormActions …>        cancel + primary action, stuck to the bottom
 *
 * First used by "Nueva propiedad"; meant to be reused by the booking/task forms.
 */
import {
  IconCircleCheckFilled,
  IconHelpCircle,
  IconMinus,
  IconPlus,
  type Icon,
} from "@tabler/icons-react";
import { Collapse, Loader } from "@mantine/core";
import { useId, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Form } from "react-router";
import classes from "./index.module.css";

/* ── FormCard ─────────────────────────────────────────── */

interface FormCardProps {
  children: ReactNode;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  /** Submit to the route action with React Router's <Form> instead of handling it in JS. */
  method?: "post";
  /** Move focus to the next field on Enter instead of submitting early. */
  enterToAdvance?: boolean;
}

export function FormCard({ children, onSubmit, method, enterToAdvance = true }: FormCardProps) {
  const handleKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (!enterToAdvance || e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    if (!(target instanceof HTMLInputElement)) return;
    // Comboboxes (Select) use Enter to pick an option.
    if (target.getAttribute("role") === "combobox" || target.closest("[role=combobox]")) return;
    if (target.getAttribute("aria-expanded") === "true") return;

    const fields = Array.from(
      e.currentTarget.querySelectorAll<HTMLInputElement>(
        "input:not([type=hidden]):not([disabled]):not([readonly]):not([tabindex='-1'])",
      ),
    ).filter((el) => el.offsetParent !== null);
    const index = fields.indexOf(target);
    const next = fields[index + 1];
    if (index >= 0 && next) {
      e.preventDefault();
      next.focus();
    }
  };

  if (method) {
    return (
      <Form method={method} className={classes.formCard} noValidate onSubmit={onSubmit} onKeyDown={handleKeyDown}>
        {children}
      </Form>
    );
  }

  return (
    <form className={classes.formCard} noValidate onSubmit={onSubmit} onKeyDown={handleKeyDown}>
      {children}
    </form>
  );
}

/* ── FormSection ──────────────────────────────────────── */

interface FormSectionProps {
  /** The header's mark: an icon, or with [step] the step's number in its place. */
  icon?: Icon;
  /** Numbers the section as a step of the form (1, 2, 3…) instead of showing an icon. */
  step?: number;
  title: string;
  description?: string;
  /** Small "Opcional" tag next to the title. */
  optionalLabel?: string;
  /** A button or status next to the title, e.g. "Nuevo token". Drops below it on narrow screens. */
  action?: ReactNode;
  children: ReactNode;
}

export function FormSection({
  icon: SectionIcon,
  step,
  title,
  description,
  optionalLabel,
  action,
  children,
}: FormSectionProps) {
  const titleId = useId();
  return (
    <section className={classes.section} aria-labelledby={titleId}>
      <header className={classes.sectionHead}>
        {step !== undefined ? (
          <span className={classes.sectionStep} aria-hidden="true">
            {step}
          </span>
        ) : (
          SectionIcon && (
            <span className={classes.sectionIcon} aria-hidden="true">
              <SectionIcon size={20} stroke={1.75} />
            </span>
          )
        )}
        <div className={classes.sectionHeadText}>
          <h2 id={titleId} className={classes.sectionTitle}>
            {title}
            {optionalLabel && <span className={classes.optional}>{optionalLabel}</span>}
          </h2>
          {description && <p className={classes.sectionDescription}>{description}</p>}
        </div>
        {action && <div className={classes.sectionAction}>{action}</div>}
      </header>
      <div className={classes.sectionBody}>{children}</div>
    </section>
  );
}

/** Responsive row of fields inside a section. */
export function FieldRow({ children, columns = "equal" }: { children: ReactNode; columns?: "equal" | "zip" }) {
  return (
    <div className={classes.fieldRow} data-columns={columns}>
      {children}
    </div>
  );
}

/* ── ChoiceGroup ──────────────────────────────────────── */

export interface ChoiceOption {
  value: string;
  label: string;
  icon?: ReactNode;
}

interface ChoiceGroupProps {
  label: string;
  /** Form field name; rendered as a hidden input so plain form posts see it. */
  name?: string;
  value: string;
  onChange: (value: string) => void;
  options: ChoiceOption[];
  disabled?: boolean;
  description?: ReactNode;
}

/** A small set of mutually exclusive options shown as pills (radio group). */
export function ChoiceGroup({ label, name, value, onChange, options, disabled, description }: ChoiceGroupProps) {
  const labelId = useId();
  const move = (delta: number) => {
    const index = options.findIndex((o) => o.value === value);
    // Nothing selected: forward picks the first option, backward the last.
    const next =
      index < 0
        ? options[delta > 0 ? 0 : options.length - 1]
        : options[(index + delta + options.length) % options.length];
    onChange(next.value);
    requestAnimationFrame(() =>
      document.getElementById(`${labelId}-${next.value}`)?.focus(),
    );
  };
  return (
    <div className={classes.field}>
      <span id={labelId} className={classes.label}>
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className={classes.choices}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowDown") {
            e.preventDefault();
            move(1);
          } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
            e.preventDefault();
            move(-1);
          }
        }}
      >
        {options.map((option, index) => {
          const selected = option.value === value;
          // With nothing selected, the first option takes the tab stop.
          const tabStop = selected || (index === 0 && !options.some((o) => o.value === value));
          return (
            <button
              key={option.value}
              id={`${labelId}-${option.value}`}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={tabStop ? 0 : -1}
              className={classes.choice}
              data-selected={selected || undefined}
              disabled={disabled}
              onClick={() => onChange(option.value)}
            >
              {option.icon}
              {option.label}
            </button>
          );
        })}
      </div>
      {description && <p className={classes.choiceDescription}>{description}</p>}
      {name && <input type="hidden" name={name} value={value} />}
    </div>
  );
}

/* ── StepperField ─────────────────────────────────────── */

interface StepperFieldProps {
  id?: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
  error?: ReactNode;
  decreaseLabel: string;
  increaseLabel: string;
}

export function StepperField({
  id,
  label,
  value,
  onChange,
  min = 0,
  max,
  disabled,
  error,
  decreaseLabel,
  increaseLabel,
}: StepperFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const clamp = (n: number) => {
    const lower = Math.max(min, Number.isFinite(n) ? n : min);
    return max !== undefined ? Math.min(max, lower) : lower;
  };
  // While the user types, the box holds their raw text (which may be empty);
  // it is clamped and written back when the field loses focus.
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (n: number) => {
    setDraft(null);
    onChange(clamp(n));
  };
  return (
    <div className={classes.field}>
      <label className={classes.label} htmlFor={inputId}>
        {label}
      </label>
      <div className={classes.stepper} data-error={error ? true : undefined}>
        <button
          type="button"
          aria-label={decreaseLabel}
          disabled={disabled || value <= min}
          onClick={() => commit(value - 1)}
        >
          <IconMinus size={16} stroke={2} />
        </button>
        <input
          id={inputId}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={draft ?? value}
          disabled={disabled}
          onChange={(e) => {
            const raw = e.currentTarget.value;
            setDraft(raw);
            const n = parseInt(raw, 10);
            // Pass valid in-range numbers through right away; anything else
            // (empty, below min, above max) waits for blur.
            if (Number.isFinite(n) && n === clamp(n)) onChange(n);
          }}
          onBlur={() => {
            if (draft !== null) commit(parseInt(draft, 10));
          }}
        />
        <button
          type="button"
          aria-label={increaseLabel}
          disabled={disabled || (max !== undefined && value >= max)}
          onClick={() => commit(value + 1)}
        >
          <IconPlus size={16} stroke={2} />
        </button>
      </div>
      {error && <p className={classes.error}>{error}</p>}
    </div>
  );
}

/* ── ChannelConnectCard ───────────────────────────────── */

interface ChannelConnectCardProps {
  /** Brand mark (e.g. a Tabler brand icon). */
  logo: ReactNode;
  name: string;
  description: string;
  connectLabel: string;
  /** "Hacerlo más tarde". Leave out to hide it (e.g. a channel that is already connected). */
  laterLabel?: string;
  helpLabel: string;
  /** Steps shown under "¿Dónde encuentro…?". */
  helpContent: ReactNode;
  /** Field shown once the card is opened (usually the URL input). */
  children: ReactNode;
  /** The current value is a valid link: shows a green tick in the header. */
  valid?: boolean;
  validLabel?: string;
  /** Start opened (e.g. when the field already has a value). */
  defaultOpened?: boolean;
  /** "Hacerlo más tarde": close the card and drop whatever was typed. */
  onLater?: () => void;
  disabled?: boolean;
}

export function ChannelConnectCard({
  logo,
  name,
  description,
  connectLabel,
  laterLabel,
  helpLabel,
  helpContent,
  children,
  valid,
  validLabel,
  defaultOpened = false,
  onLater,
  disabled,
}: ChannelConnectCardProps) {
  const [opened, setOpened] = useState(defaultOpened);
  const [helpOpened, setHelpOpened] = useState(false);
  const bodyId = useId();

  return (
    <div className={classes.channel} data-opened={opened || undefined}>
      <div className={classes.channelHead}>
        <span className={classes.channelLogo} aria-hidden="true">
          {logo}
        </span>
        <div className={classes.channelText}>
          <span className={classes.channelName}>
            {name}
            {valid && (
              <span className={classes.channelValid}>
                <IconCircleCheckFilled size={16} />
                {validLabel}
              </span>
            )}
          </span>
          <span className={classes.channelDescription}>{description}</span>
        </div>
        {!opened && (
          <button
            type="button"
            className={classes.pill}
            onClick={() => setOpened(true)}
            aria-expanded={false}
            aria-controls={bodyId}
            disabled={disabled}
          >
            {connectLabel}
          </button>
        )}
      </div>
      <Collapse in={opened} id={bodyId}>
        <div className={classes.channelBody}>
          {children}
          <div className={classes.channelFooter}>
            <button
              type="button"
              className={classes.linkButton}
              onClick={() => setHelpOpened((o) => !o)}
              aria-expanded={helpOpened}
            >
              <IconHelpCircle size={16} stroke={1.75} />
              {helpLabel}
            </button>
            {laterLabel && (
              <button
                type="button"
                className={classes.linkButton}
                data-tone="muted"
                onClick={() => {
                  setOpened(false);
                  setHelpOpened(false);
                  onLater?.();
                }}
              >
                {laterLabel}
              </button>
            )}
          </div>
          <Collapse in={helpOpened}>
            <div className={classes.help}>{helpContent}</div>
          </Collapse>
        </div>
      </Collapse>
    </div>
  );
}

/* ── StickyFormActions ────────────────────────────────── */

interface StickyFormActionsProps {
  cancelLabel: string;
  onCancel: () => void;
  submitLabel: string;
  submittingLabel?: string;
  submitting?: boolean;
  /** Short helper or live summary on the left, e.g. "Los campos con * son obligatorios". */
  hint?: ReactNode;
  submitIcon?: ReactNode;
  /** Something must be fixed first: the submit button can't be pressed. */
  submitDisabled?: boolean;
}

export function StickyFormActions({
  cancelLabel,
  onCancel,
  submitLabel,
  submittingLabel,
  submitting = false,
  hint,
  submitIcon,
  submitDisabled = false,
}: StickyFormActionsProps) {
  return (
    <div className={classes.actionsBar}>
      {hint && <span className={classes.actionsHint}>{hint}</span>}
      <div className={classes.actionsButtons}>
        <button type="button" className={classes.btnSecondary} onClick={onCancel} disabled={submitting}>
          {cancelLabel}
        </button>
        <button
          type="submit"
          className={classes.btnPrimary}
          disabled={submitting || submitDisabled}
          aria-busy={submitting}
        >
          {submitting ? <Loader size={16} color="white" /> : submitIcon}
          {submitting && submittingLabel ? submittingLabel : submitLabel}
        </button>
      </div>
    </div>
  );
}

/* ── Small helpers ────────────────────────────────────── */

/** Pill note under a row of fields, e.g. "3 noches". */
export function FieldNote({ children }: { children: ReactNode }) {
  return <span className={classes.fieldNote}>{children}</span>;
}

/** One-line live summary for StickyFormActions' hint: "Ana López · Ático · 4–7 dic". */
export function FormSummary({ strong, parts }: { strong?: string; parts: string[] }) {
  if (!strong && parts.length === 0) return null;
  return (
    <span className={classes.summary}>
      {strong && <span className={classes.summaryStrong}>{strong}</span>}
      {strong && parts.length > 0 && " · "}
      {parts.join(" · ")}
    </span>
  );
}
