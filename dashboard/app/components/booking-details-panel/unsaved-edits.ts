import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

/**
 * One section's pending edit. Inside the booking modal every editable section reports its
 * edit here instead of drawing its own save bar, so the modal shows a single, always visible
 * "Save changes" bar for all of them (stay times included).
 */
export interface UnsavedEdit {
  /** Section name shown in the bar ("Booking & contact"). */
  label: string;
  dirty: boolean;
  /** False while the edit is invalid or already saving. */
  canSave: boolean;
  saving?: boolean;
  /** Saves the edit; on failure it shows its own error and stays dirty. */
  save: () => Promise<void> | void;
  discard: () => void;
}

interface Registry {
  set: (id: string, edit: UnsavedEdit | null) => void;
}

const UnsavedEditsContext = createContext<Registry | null>(null);

/**
 * Reports a section's edit to the enclosing booking modal. Returns false outside of it
 * (e.g. the task panel), where the section keeps drawing its own save bar.
 */
export function useUnsavedEdit(id: string, edit: UnsavedEdit): boolean {
  const registry = useContext(UnsavedEditsContext);
  // Keep the latest callbacks without re-registering on every render.
  const latest = useRef(edit);
  latest.current = edit;
  const { dirty, canSave, saving, label } = edit;

  useEffect(() => {
    if (!registry) return;
    registry.set(
      id,
      dirty
        ? {
            label,
            dirty,
            canSave,
            saving,
            save: () => latest.current.save(),
            discard: () => latest.current.discard(),
          }
        : null,
    );
  }, [registry, id, dirty, canSave, saving, label]);

  useEffect(() => {
    if (!registry) return;
    return () => registry.set(id, null);
  }, [registry, id]);

  return registry !== null;
}

export interface UnsavedEditsState {
  edits: [string, UnsavedEdit][];
  saving: boolean;
  saveAll: () => Promise<void>;
  discardAll: () => void;
}

export const UnsavedEditsProvider = UnsavedEditsContext.Provider;

/** The modal's side: collects the sections' edits for the single save bar. */
export function useUnsavedEditsRegistry(): {
  registry: Registry;
  state: UnsavedEditsState;
} {
  const [edits, setEdits] = useState<Record<string, UnsavedEdit>>({});
  const [savingAll, setSavingAll] = useState(false);

  const registry = useMemo<Registry>(
    () => ({
      set: (id, edit) =>
        setEdits((prev) => {
          if (!edit) {
            if (!(id in prev)) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          }
          return { ...prev, [id]: edit };
        }),
    }),
    [],
  );

  const editsRef = useRef(edits);
  editsRef.current = edits;

  const saveAll = useCallback(async () => {
    setSavingAll(true);
    try {
      // One after the other: several sections PATCH the same booking.
      for (const edit of Object.values(editsRef.current)) {
        if (edit.canSave) await edit.save();
      }
    } finally {
      setSavingAll(false);
    }
  }, []);

  const discardAll = useCallback(() => {
    for (const edit of Object.values(editsRef.current)) edit.discard();
  }, []);

  const list = Object.entries(edits);
  return {
    registry,
    state: {
      edits: list,
      saving: savingAll || list.some(([, e]) => e.saving),
      saveAll,
      discardAll,
    },
  };
}
