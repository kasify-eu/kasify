import { Modal } from "@mantine/core";
import { IconBuilding, IconChevronRight, IconLock } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { ModalHead, kitModalProps, modalClasses as classes } from "~/components/modal-kit";

type IntegrationOption = {
  id: string;
  name: string;
  descriptionKey: string;
  icon: React.ReactNode;
};

const ICON_PROPS = {
  size: 20,
  stroke: 1.75,
} as const;

const integrationOptions: IntegrationOption[] = [
  {
    id: "nuki",
    name: "Nuki",
    descriptionKey: "integrations.modal.nuki.description",
    icon: <IconLock {...ICON_PROPS} />,
  },
  {
    id: "unifi",
    name: "Unifi Access",
    descriptionKey: "integrations.modal.unifi.description",
    icon: <IconLock {...ICON_PROPS} />,
  },
  {
    id: "ses-hospedajes",
    name: "SES Hospedajes",
    descriptionKey: "integrations.modal.sesHospedajes.description",
    icon: <IconBuilding {...ICON_PROPS} />,
  },
];

type IntegrationSelectionModalProps = {
  opened: boolean;
  onClose: () => void;
  onSelect: (integrationId: string) => void;
};

export function IntegrationSelectionModal({
  opened,
  onClose,
  onSelect,
}: IntegrationSelectionModalProps) {
  const { t } = useTranslation();
  return (
    <Modal {...kitModalProps} opened={opened} onClose={onClose} size="md">
      <div className={classes.body}>
        <ModalHead title={t("integrations.add")} subtitle={t("integrations.modal.subtitle")} onClose={onClose} />
        <span className={classes.sectionLabel}>{t("integrations.modal.availableLabel")}</span>
        <ul className={classes.options}>
          {integrationOptions.map((integration) => (
            <li key={integration.id}>
              <button type="button" className={classes.option} onClick={() => onSelect(integration.id)}>
                <span className={classes.optionIcon} aria-hidden="true">
                  {integration.icon}
                </span>
                <span className={classes.optionMain}>
                  <span className={classes.optionName}>{integration.name}</span>
                  <span className={classes.optionDesc}>{t(integration.descriptionKey)}</span>
                </span>
                <IconChevronRight size={18} className={classes.optionChevron} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
