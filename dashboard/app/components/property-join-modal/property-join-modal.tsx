import {useEffect, useState} from "react";
import {Loader, Modal, TextInput} from "@mantine/core";
import {IconAlertCircle, IconArrowRight, IconCircleCheck, IconTicket, IconX} from "@tabler/icons-react";
import {Trans, useTranslation} from "react-i18next";
import {ApiClient, ApiClientError, createApiConfig} from "~/lib/api-client";
import {useNavigate} from "react-router";
import {modalClasses as classes} from "~/components/modal-kit";

export type PropertyJoinInitialState =
    | {
          status: "success";
          propertyName: string;
          propertyId: string;
      }
    | {
          status: "error";
          code: string | null;
          message: string;
      };

type PropertyJoinModalProps = {
    opened: boolean;
    onClose: () => void;
    initialState?: PropertyJoinInitialState | null;
};

type ModalState = "input" | "success" | "error";

type JoinResult = {
    propertyName: string;
    propertyId: string;
};

function translateErrorCode(
    t: ReturnType<typeof useTranslation>["t"],
    code: string | null | undefined,
): string {
    if (code) {
        const key = `propertyJoinModal.error.${code}`;
        const translated = t(key);
        if (translated !== key) return translated;
    }
    return t("propertyJoinModal.joinError");
}

export function PropertyJoinModal({opened, onClose, initialState}: PropertyJoinModalProps) {
    const {t} = useTranslation();
    const [state, setState] = useState<ModalState>("input");
    const [code, setCode] = useState("");
    const [joinResult, setJoinResult] = useState<JoinResult | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const navigate = useNavigate();

    useEffect(() => {
        if (!opened || !initialState) return;
        if (initialState.status === "success") {
            setJoinResult({
                propertyName: initialState.propertyName,
                propertyId: initialState.propertyId,
            });
            setState("success");
            setError(null);
        } else {
            setError(translateErrorCode(t, initialState.code));
            setState("error");
            setJoinResult(null);
        }
    }, [opened, initialState, t]);

    const handleClose = () => {
        setState("input");
        setCode("");
        setJoinResult(null);
        setError(null);
        onClose();
    };

    const handleTryAgain = () => {
        setState("input");
        setCode("");
        setError(null);
    };

    const handleJoin = async () => {
        if (!code.trim()) {
            setError(t("propertyJoinModal.codeError"));
            return;
        }

        setLoading(true);
        setError(null);

        try {
            const apiClient = ApiClient.createFromBrowser(createApiConfig());
            const response = await apiClient.acceptInvitation(code.trim());
            setJoinResult({
                propertyName: response.data.propertyName,
                propertyId: response.data.propertyId,
            });
            setState("success");
        } catch (err) {
            const errorCode = err instanceof ApiClientError ? err.code : null;
            setError(translateErrorCode(t, errorCode));
        } finally {
            setLoading(false);
        }
    };

    const handleViewProperty = () => {
        if (joinResult) {
            handleClose();
            navigate(`/properties/${joinResult.propertyId}`);
        }
    };

    return (
        <Modal
            opened={opened}
            onClose={handleClose}
            withCloseButton={false}
            centered
            size="md"
            radius={18}
            padding={0}
            classNames={{content: classes.content}}
        >
            {state === "input" && (
                <div className={classes.body}>
                    <div className={classes.head}>
                        <div>
                            <h2 className={classes.title}>{t("propertyJoinModal.title")}</h2>
                            <p className={classes.subtitle}>{t("propertyJoinModal.subtitle")}</p>
                        </div>
                        <button
                            type="button"
                            onClick={handleClose}
                            className={classes.close}
                            aria-label={t("propertyJoinModal.close")}
                        >
                            <IconX size={18}/>
                        </button>
                    </div>

                    <div className={classes.form}>
                        <TextInput
                            label={t("propertyJoinModal.codeLabel")}
                            placeholder={t("propertyJoinModal.codePlaceholder")}
                            value={code}
                            onChange={(e) => setCode(e.target.value.trim())}
                            leftSection={<IconTicket size={18} className={classes.inputIcon}/>}
                            error={error}
                            data-autofocus
                            classNames={{label: classes.label, input: `${classes.input} ${classes.mono}`, error: classes.error}}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                    handleJoin();
                                }
                            }}
                        />

                        <button
                            type="button"
                            className={classes.btnPrimary}
                            onClick={handleJoin}
                            disabled={loading}
                            aria-busy={loading}
                        >
                            {loading && <Loader size={16} color="white"/>}
                            {t("propertyJoinModal.joinButton")}
                            {!loading && <IconArrowRight size={16}/>}
                        </button>

                        <div className={classes.note}>
                            <span className={classes.noteTitle}>{t("propertyJoinModal.howItWorksTitle")}</span>
                            {t("propertyJoinModal.howItWorksBody")}
                        </div>
                    </div>
                </div>
            )}

            {state === "success" && (
                <div className={`${classes.body} ${classes.result}`}>
                    <span className={classes.resultIcon} data-tone="success" aria-hidden="true">
                        <IconCircleCheck size={30}/>
                    </span>
                    <h2 className={classes.resultTitle}>{t("propertyJoinModal.successTitle")}</h2>
                    <p className={classes.resultText}>
                        <Trans
                            i18nKey="propertyJoinModal.successSubtitle"
                            values={{propertyName: joinResult?.propertyName}}
                            components={{bold: <strong/>}}
                        />
                    </p>
                    <div className={classes.actions}>
                        <button type="button" className={classes.btnPrimary} onClick={handleViewProperty}>
                            {t("propertyJoinModal.viewProperty")}
                            <IconArrowRight size={16}/>
                        </button>
                        <button type="button" className={classes.btnSecondary} onClick={handleClose}>
                            {t("propertyJoinModal.done")}
                        </button>
                    </div>
                </div>
            )}

            {state === "error" && (
                <div className={`${classes.body} ${classes.result}`}>
                    <span className={classes.resultIcon} data-tone="error" aria-hidden="true">
                        <IconAlertCircle size={30}/>
                    </span>
                    <h2 className={classes.resultTitle}>{t("propertyJoinModal.errorTitle")}</h2>
                    <p className={classes.resultText}>{error ?? t("propertyJoinModal.errorSubtitle")}</p>
                    <div className={classes.actions}>
                        <button type="button" className={classes.btnPrimary} onClick={handleTryAgain}>
                            {t("propertyJoinModal.tryAgain")}
                        </button>
                        <button type="button" className={classes.btnSecondary} onClick={handleClose}>
                            {t("propertyJoinModal.close")}
                        </button>
                    </div>
                </div>
            )}
        </Modal>
    );
}
