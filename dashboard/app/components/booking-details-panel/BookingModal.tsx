import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { LoadingOverlay, Modal } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconAlertTriangle, IconChevronDown } from "@tabler/icons-react";
import { ConfirmModal } from "~/components/modal-kit";
import { MainButton } from "~/components/main-button/main-button";
import shared from "~/components/details-drawer/details-drawer.module.css";
import classes from "./booking-modal.module.css";
import { UnsavedEditsProvider, useUnsavedEditsRegistry } from "./unsaved-edits";

export type BookingCardTone =
  | "res"
  | "hue"
  | "cob"
  | "ses"
  | "acc"
  | "lim"
  | "resu";

export interface BookingCardSpec {
  id: string;
  title: string;
  icon: ReactNode;
  tone: BookingCardTone;
  /** One line shown under the title while the card is closed. */
  summary?: ReactNode;
  /** Short neutral pill for something still to do ("1 guest missing"). */
  pending?: string | null;
  content: ReactNode;
}

interface BookingModalProps {
  opened: boolean;
  onClose: () => void;
  loading?: boolean;
  /**
   * Header + stay ticket, pinned above the scrolling area. A function receives the close
   * handler that first asks about unsaved changes.
   */
  header?: ReactNode | ((requestClose: () => void) => ReactNode);
  /** Alerts shown above the cards (errors, cancelled notice). */
  notices?: ReactNode;
  cards: BookingCardSpec[];
  footer?: ReactNode;
  /** True while a modal is stacked on top (guest detail): the booking steps back. */
  behind?: boolean;
  /** Changes whenever another booking is shown, to reset the open cards. */
  resetKey?: string | null;
  /** Modal width on desktop. */
  size?: number;
}

/**
 * Large centered modal for a booking: pinned header, an index of anchor links on the
 * left (scrolls to a section, never hides the others) and collapsible section cards.
 * Full screen on phones, where the index is dropped.
 */
export function BookingModal({
  opened,
  onClose,
  loading = false,
  header,
  notices,
  cards,
  footer,
  behind = false,
  resetKey,
  size = 1140,
}: BookingModalProps) {
  const { t } = useTranslation();
  const isMobile = useMediaQuery("(max-width: 48em)") ?? false;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);

  // Open the first card that still needs something (else the first one) for each booking.
  // Cards can arrive in two steps (the property side-load adds some), so the choice is made
  // again until the user opens or closes a card themselves.
  const touched = useRef(false);
  const cardKey = cards.map((c) => `${c.id}:${c.pending ? 1 : 0}`).join(",");
  useEffect(() => {
    touched.current = false;
    scrollRef.current?.scrollTo({ top: 0 });
  }, [resetKey, opened]);
  useEffect(() => {
    if (!opened || cards.length === 0 || touched.current) return;
    const firstPending = cards.find((c) => c.pending);
    setOpenIds(new Set([(firstPending ?? cards[0]).id]));
    setActiveId(cards[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, resetKey, cardKey]);

  const toggle = (id: string) => {
    touched.current = true;
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // While a jump scrolls smoothly, the index keeps the clicked link active.
  const jumpLock = useRef(0);
  const jumpTo = (id: string) => {
    touched.current = true;
    jumpLock.current = Date.now() + 800;
    setOpenIds((prev) => new Set(prev).add(id));
    setActiveId(id);
    // Wait a frame so the card is open before measuring where to scroll.
    requestAnimationFrame(() => {
      const container = scrollRef.current;
      const el = container?.querySelector<HTMLElement>(`[data-card="${id}"]`);
      if (!container || !el) return;
      container.scrollTo({ top: el.offsetTop - 16, behavior: "smooth" });
    });
  };

  const handleScroll = useCallback(() => {
    const container = scrollRef.current;
    if (!container || Date.now() < jumpLock.current) return;
    const els = Array.from(
      container.querySelectorAll<HTMLElement>("[data-card]"),
    );
    let current = els[0]?.dataset.card ?? null;
    for (const el of els) {
      if (el.offsetTop - container.scrollTop <= 48)
        current = el.dataset.card ?? current;
    }
    setActiveId(current);
  }, []);

  const { i18n } = useTranslation();
  const tr = t;
  const { registry, state: unsaved } = useUnsavedEditsRegistry();
  const unsavedIds = new Set(unsaved.edits.map(([id]) => id));
  const [confirmClose, setConfirmClose] = useState(false);
  useEffect(() => {
    if (!opened) setConfirmClose(false);
  }, [opened]);

  const requestClose = () => {
    if (unsaved.edits.length > 0) setConfirmClose(true);
    else onClose();
  };

  const unsavedLabels = (() => {
    const labels = unsaved.edits.map(([, e]) => e.label);
    try {
      return new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(
        labels,
      );
    } catch {
      return labels.join(", ");
    }
  })();
  const canSaveAll =
    unsaved.edits.some(([, e]) => e.canSave) && !unsaved.saving;

  return (
    <>
      <Modal
        opened={opened}
        onClose={requestClose}
        withCloseButton={false}
        centered
        size={size}
        radius={isMobile ? 0 : 26}
        fullScreen={isMobile}
        padding={0}
        transitionProps={{ transition: "pop", duration: 140 }}
        overlayProps={{ backgroundOpacity: 0.32, blur: 2 }}
        classNames={{ content: classes.content, body: classes.body }}
      >
        <UnsavedEditsProvider value={registry}>
          <div
            className={`${shared.panel} ${shared.bm} ${classes.shell}`}
            data-behind={behind || undefined}
            onKeyDown={(e) => {
              // Cmd/Ctrl+S saves everything pending, like in a document.
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                e.preventDefault();
                if (canSaveAll) void unsaved.saveAll();
              }
            }}
          >
            <LoadingOverlay visible={loading} zIndex={10} />
            {typeof header === "function" ? header(requestClose) : header}
            <div className={classes.main}>
              {!isMobile && cards.length > 0 && (
                <nav
                  className={classes.nav}
                  aria-label={t("bookingModal.jumpTo") as string}
                >
                  <div className={classes.navLabel}>
                    {t("bookingModal.jumpTo") as string}
                  </div>
                  {cards.map((card) => (
                    <button
                      key={card.id}
                      type="button"
                      className={classes.navLink}
                      data-active={activeId === card.id || undefined}
                      onClick={() => jumpTo(card.id)}
                    >
                      <span className={classes.navIcon}>{card.icon}</span>
                      <span className={classes.navText}>{card.title}</span>
                      {unsavedIds.has(card.id) ? (
                        <span className={classes.navUnsaved} aria-hidden />
                      ) : (
                        card.pending && (
                          <span className={classes.navDot} aria-hidden />
                        )
                      )}
                    </button>
                  ))}
                </nav>
              )}
              <div
                className={classes.scroll}
                ref={scrollRef}
                onScroll={handleScroll}
              >
                {notices}
                {cards.map((card) => {
                  const open = openIds.has(card.id);
                  return (
                    <section
                      key={card.id}
                      data-card={card.id}
                      className={classes.card}
                      data-open={open || undefined}
                      data-unsaved={unsavedIds.has(card.id) || undefined}
                    >
                      <button
                        type="button"
                        className={classes.cardHead}
                        onClick={() => toggle(card.id)}
                        aria-expanded={open}
                      >
                        <span className={classes.tile} data-tone={card.tone}>
                          {card.icon}
                        </span>
                        <span className={classes.cardTitles}>
                          <span className={classes.cardTitle}>
                            {card.title}
                          </span>
                          {!open && card.summary && (
                            <span className={classes.cardSummary}>
                              {card.summary}
                            </span>
                          )}
                          {card.pending && (
                            <span className={classes.pendingInline}>
                              {card.pending}
                            </span>
                          )}
                        </span>
                        {unsavedIds.has(card.id) ? (
                          <span className={classes.unsavedPill}>
                            {tr("bookingModal.unsavedPill") as string}
                          </span>
                        ) : (
                          card.pending && (
                            <span className={classes.pendingPill}>
                              {card.pending}
                            </span>
                          )
                        )}
                        <span className={classes.chev} aria-hidden>
                          <IconChevronDown size={16} stroke={2.2} />
                        </span>
                      </button>
                      {/* Closed cards stay mounted (hidden) so their unsaved edits survive. */}
                      <div className={classes.cardBody} hidden={!open}>
                        {card.content}
                      </div>
                    </section>
                  );
                })}
                {footer}
              </div>
            </div>
            {unsaved.edits.length > 0 && (
              <div
                className={classes.saveBar}
                role="region"
                aria-label={tr("bookingDetails.unsavedChanges") as string}
              >
                <span className={classes.saveDot} aria-hidden />
                <span className={classes.saveText}>
                  <strong>
                    {tr("bookingDetails.unsavedChanges") as string}
                  </strong>
                  <span className={classes.saveWhere}>{unsavedLabels}</span>
                </span>
                <MainButton
                  variant="default"
                  onClick={unsaved.discardAll}
                  disabled={unsaved.saving}
                >
                  {tr("bookingModal.discard") as string}
                </MainButton>
                <MainButton
                  onClick={() => void unsaved.saveAll()}
                  loading={unsaved.saving}
                  disabled={!canSaveAll}
                >
                  {tr("bookingDetails.saveChanges") as string}
                </MainButton>
              </div>
            )}
          </div>
        </UnsavedEditsProvider>
      </Modal>

      <ConfirmModal
        opened={confirmClose}
        onClose={() => setConfirmClose(false)}
        onConfirm={() => {
          unsaved.discardAll();
          setConfirmClose(false);
          onClose();
        }}
        zIndex={400}
        icon={<IconAlertTriangle size={20} />}
        title={tr("bookingModal.closeConfirm.title") as string}
        body={
          tr("bookingModal.closeConfirm.body", {
            sections: unsavedLabels,
          }) as string
        }
        cancelLabel={tr("bookingModal.closeConfirm.keep") as string}
        confirmLabel={tr("bookingModal.discard") as string}
      />
    </>
  );
}
