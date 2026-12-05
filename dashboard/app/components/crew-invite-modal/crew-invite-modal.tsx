import {useState} from "react";
import {CopyButton, Modal, Select, TextInput} from "@mantine/core";
import {IconArrowRight, IconCheck, IconCircleCheck, IconCopy, IconMail, IconShield} from "@tabler/icons-react";
import {useTranslation} from "react-i18next";
import {ApiClient, ApiClientError, createApiConfig} from "~/lib/api-client";
import {KitButton, ModalHead, kitInputClassNames, kitModalProps, modalClasses as classes} from "~/components/modal-kit";
import type {PropertyAccessLevel, PropertyInvitation} from "~/types/crew";

type CrewInviteModalProps = {
    opened: boolean;
    onClose: () => void;
    propertyId: string;
};

type ModalState = "input" | "success";

export function CrewInviteModal({opened, onClose, propertyId}: CrewInviteModalProps) {
    const {t, i18n} = useTranslation();
    const [state, setState] = useState<ModalState>("input");
    const [email, setEmail] = useState("");
    const [accessLevel, setAccessLevel] = useState<PropertyAccessLevel>("staff");
    const [invitation, setInvitation] = useState<PropertyInvitation | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [fieldError, setFieldError] = useState<string | null>(null);

    const handleClose = () => {
        setState("input");
        setEmail("");
        setAccessLevel("contractor");
        setInvitation(null);
        setError(null);
        setFieldError(null);
        onClose();
    };

    const handleGenerateCode = async () => {
        setError(null);
        setFieldError(null);

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!email || !emailRegex.test(email)) {
            setFieldError(t("crewInviteModal.emailError"));
            return;
        }

        setLoading(true);

        try {
            const apiClient = ApiClient.createFromBrowser(createApiConfig());
            const locale = i18n.language.startsWith("es") ? "es" : "en";
            const response = await apiClient.createCrewInvitation(propertyId, {
                ...(email ? {email} : {}),
                accessLevel,
                locale,
            });
            setInvitation(response.data);
            setState("success");
        } catch (err) {
            // Never show the API's English message: translate the code, generic fallback.
            const code = err instanceof ApiClientError ? err.code : null;
            const key = code ? `crewInviteModal.error.${code}` : null;
            setError(key && t(key) !== key ? t(key) : t("crewInviteModal.generateError"));
        } finally {
            setLoading(false);
        }
    };

    return (
        <Modal {...kitModalProps} opened={opened} onClose={handleClose} size="md">
            {state === "input" ? (
                <div className={classes.body}>
                    <ModalHead
                        title={t("crewInviteModal.title")}
                        subtitle={t("crewInviteModal.subtitle")}
                        onClose={handleClose}
                    />

                    <div className={classes.form}>
                        <TextInput
                            label={t("crewInviteModal.emailLabel")}
                            placeholder={t("crewInviteModal.emailPlaceholder")}
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            leftSection={<IconMail size={18} className={classes.inputIcon}/>}
                            error={fieldError}
                            data-autofocus
                            classNames={kitInputClassNames}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                    handleGenerateCode();
                                }
                            }}
                        />

                        <Select
                            label={t("crewInviteModal.roleLabel")}
                            value={accessLevel}
                            onChange={(v) => setAccessLevel((v ?? "contractor") as PropertyAccessLevel)}
                            leftSection={<IconShield size={18} className={classes.inputIcon}/>}
                            allowDeselect={false}
                            data={[
                                {value: "manager", label: t("crewInviteModal.role.manager")},
                                {value: "staff", label: t("crewInviteModal.role.staff")},
                                {value: "contractor", label: t("crewInviteModal.role.contractor")},
                            ]}
                            description={t(`crewInviteModal.roleInfo.${accessLevel}`)}
                            inputWrapperOrder={["label", "input", "description", "error"]}
                            classNames={kitInputClassNames}
                        />

                        {error && <p className={classes.formError} role="alert">{error}</p>}

                        <KitButton onClick={handleGenerateCode} loading={loading}>
                            {t("crewInviteModal.generateButton")}
                            <IconArrowRight size={16}/>
                        </KitButton>

                        <p className={classes.note}>{t("crewInviteModal.securityNoticeBody")}</p>
                    </div>
                </div>
            ) : (
                <div className={`${classes.body} ${classes.result}`}>
                    <span className={classes.resultIcon} data-tone="success" aria-hidden="true">
                        <IconCircleCheck size={30}/>
                    </span>
                    <h2 className={classes.resultTitle}>{t("crewInviteModal.successTitle")}</h2>
                    <p className={classes.resultText}>{t("crewInviteModal.successSubtitle")}</p>

                    <div className={`${classes.note} ${classes.code}`}>{invitation?.token}</div>

                    <div className={classes.actions}>
                        <CopyButton value={invitation?.token || ""}>
                            {({copied, copy}) => (
                                <KitButton onClick={copy}>
                                    {copied ? <IconCheck size={16}/> : <IconCopy size={16}/>}
                                    {copied ? t("crewInviteModal.copiedButton") : t("crewInviteModal.copyButton")}
                                </KitButton>
                            )}
                        </CopyButton>
                        <KitButton variant="secondary" onClick={handleClose}>
                            {t("crewInviteModal.done")}
                        </KitButton>
                    </div>

                    {email && (
                        <p className={classes.sentTo}>
                            <IconMail size={16}/>
                            {t("crewInviteModal.sentTo", {email})}
                        </p>
                    )}
                </div>
            )}
        </Modal>
    );
}
