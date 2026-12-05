/**
 * Modal kit: shared look of every modal.
 *
 *   <Modal {...kitModalProps} opened={…} onClose={…}>
 *     <div className={modalClasses.body}>
 *       <ModalHead title="…" subtitle="…" onClose={onClose} />
 *       …fields with kitInputClassNames…
 *       <div className={modalClasses.footer}>
 *         <button className={modalClasses.btnSecondary}>Cancelar</button>
 *         <KitButton variant="primary" loading={…}>Guardar</KitButton>
 *       </div>
 *     </div>
 *   </Modal>
 */
import { Loader, Modal } from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import classes from "./modal.module.css";

export { classes as modalClasses };

/** Props for Mantine's <Modal>: no Mantine header (ModalHead draws it), kit radius and body. */
export const kitModalProps = {
  withCloseButton: false,
  centered: true,
  radius: 18,
  padding: 0,
  classNames: { content: classes.content },
} as const;

/** classNames for Mantine inputs (TextInput, Select, Textarea…) inside a kit modal. */
export const kitInputClassNames = {
  label: classes.label,
  input: classes.input,
  error: classes.error,
  description: classes.hint,
};

interface ModalHeadProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Round icon left of the title (confirmations). */
  icon?: ReactNode;
  tone?: "indigo" | "success" | "danger";
  onClose?: () => void;
  titleId?: string;
}

export function ModalHead({ title, subtitle, icon, tone = "indigo", onClose, titleId }: ModalHeadProps) {
  const { t } = useTranslation();
  return (
    <div className={classes.head}>
      <div className={classes.headMain}>
        {icon && (
          <span className={classes.headIcon} data-tone={tone} aria-hidden="true">
            {icon}
          </span>
        )}
        <div>
          <h2 className={classes.title} id={titleId}>
            {title}
          </h2>
          {subtitle && <p className={classes.subtitle}>{subtitle}</p>}
        </div>
      </div>
      {onClose && (
        <button type="button" className={classes.close} onClick={onClose} aria-label={t("common.close")}>
          <IconX size={18} stroke={2} />
        </button>
      )}
    </div>
  );
}

interface KitButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "danger";
  /** sm: 36px, auto width (inline editors in drawers). */
  size?: "md" | "sm";
  loading?: boolean;
}

const VARIANT_CLASS = {
  primary: classes.btnPrimary,
  secondary: classes.btnSecondary,
  danger: classes.btnDanger,
};

/** Pill button of the kit; `loading` shows a spinner and disables it. */
export function KitButton({
  variant = "primary",
  size = "md",
  loading,
  disabled,
  className,
  children,
  type,
  ...rest
}: KitButtonProps) {
  return (
    <button
      type={type ?? "button"}
      className={`${VARIANT_CLASS[variant]}${className ? ` ${className}` : ""}`}
      disabled={disabled || loading}
      data-size={size === "sm" ? "sm" : undefined}
      data-loading={loading || undefined}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Loader size={16} color={variant === "secondary" ? "gray" : "white"} /> : children}
    </button>
  );
}

interface ConfirmModalProps {
  opened: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: ReactNode;
  /** Text under the title. */
  body?: ReactNode;
  icon?: ReactNode;
  /** danger: rose confirm button and red icon (delete, cancel, revoke…). */
  tone?: "indigo" | "danger";
  confirmLabel: ReactNode;
  cancelLabel: ReactNode;
  loading?: boolean;
  /** Translated error of the last attempt. */
  error?: string | null;
  /** Extra content between the text and the footer. */
  children?: ReactNode;
  size?: number | string;
  /** Above a drawer that is itself above the page. */
  zIndex?: number;
}

/** Confirmation dialog: icon + title + text, footer with cancel / confirm. */
export function ConfirmModal({
  opened,
  onClose,
  onConfirm,
  title,
  body,
  icon,
  tone = "danger",
  confirmLabel,
  cancelLabel,
  loading,
  error,
  children,
  size = 440,
  zIndex,
}: ConfirmModalProps) {
  return (
    <Modal {...kitModalProps} opened={opened} onClose={loading ? () => {} : onClose} size={size} zIndex={zIndex}>
      <div className={classes.body}>
        <ModalHead title={title} icon={icon} tone={tone} onClose={loading ? undefined : onClose} />
        <div className={classes.form}>
          {body && <p className={classes.text}>{body}</p>}
          {children}
          {error && (
            <p className={classes.formError} role="alert">
              {error}
            </p>
          )}
        </div>
        <div className={classes.footer}>
          {/* Focus lands on the safe choice, never on the destructive one. */}
          <KitButton variant="secondary" onClick={onClose} disabled={loading} data-autofocus>
            {cancelLabel}
          </KitButton>
          <KitButton variant={tone === "danger" ? "danger" : "primary"} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </KitButton>
        </div>
      </div>
    </Modal>
  );
}
