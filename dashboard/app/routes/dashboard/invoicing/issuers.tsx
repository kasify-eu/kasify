import { useMemo, useState } from "react";
import { Link, useLoaderData, useRevalidator } from "react-router";
import { useTranslation } from "react-i18next";
import { Container, Modal, Select, Switch, TextInput, Textarea } from "@mantine/core";
import { IconAlertTriangle, IconArrowLeft, IconBuildingBank, IconTrash } from "@tabler/icons-react";
import type { Route } from "./+types/issuers";
import { ApiClient, ApiClientError, createApiConfig, handleApiError } from "~/lib/api-client";
import { countryName, countryOptions } from "~/lib/countries";
import { translateApiError } from "~/lib/invoicing";
import { showErrorToast, showSuccessToast } from "~/lib/toast";
import { ListEmpty, ListHeader, ListPage, StatusPill } from "~/components/list-kit";
import {
  ConfirmModal,
  KitButton,
  ModalHead,
  kitInputClassNames,
  kitModalProps,
  modalClasses,
} from "~/components/modal-kit";
import { GeoLocationSelect } from "~/components/geo-location-select";
import { SPAIN_ALPHA3 } from "~/types/geo";
import { PropertyAccessLevel } from "~/types/properties";
import type { Issuer, IssuerRequest } from "~/types/invoicing";
import classes from "./invoicing.module.css";

export async function loader({ request }: Route.LoaderArgs) {
  try {
    const apiClient = await ApiClient.createAuthenticated(request, createApiConfig());
    const [issuersResponse, propertiesResponse] = await Promise.all([
      apiClient.getIssuers(true),
      apiClient.getProperties(),
    ]);
    const own = propertiesResponse.data.properties.filter(
      (p) => (p.role ?? PropertyAccessLevel.Owner) === PropertyAccessLevel.Owner,
    );
    // The SES landlord tax ID only suggests the first issuer's (specs/invoicing.md INV-002).
    const suggestedTaxId = own.find((p) => p.arrendador_nif)?.arrendador_nif ?? "";
    return { issuers: issuersResponse.data.issuers, suggestedTaxId, error: null, errorCode: null };
  } catch (error) {
    const apiError = handleApiError(error);
    return {
      issuers: [] as Issuer[],
      suggestedTaxId: "",
      error: apiError.message,
      errorCode: error instanceof ApiClientError ? error.code : null,
    };
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Kasify | Issuers" }];
}

type FormState = Record<
  | "legal_name"
  | "tax_id"
  | "vat_number"
  | "address"
  | "postal_code"
  | "city"
  | "province"
  | "province_id"
  | "city_id"
  | "country"
  | "email"
  | "phone"
  | "footer_text",
  string
> & { is_default: boolean };

function formFrom(issuer: Issuer | null, suggestedTaxId: string): FormState {
  return {
    legal_name: issuer?.legal_name ?? "",
    tax_id: issuer?.tax_id ?? suggestedTaxId,
    vat_number: issuer?.vat_number ?? "",
    address: issuer?.address ?? "",
    postal_code: issuer?.postal_code ?? "",
    city: issuer?.city ?? "",
    province: issuer?.province ?? "",
    province_id: issuer?.province_id ?? "",
    city_id: issuer?.city_id ?? "",
    country: issuer?.country ?? "ES",
    email: issuer?.email ?? "",
    phone: issuer?.phone ?? "",
    footer_text: issuer?.footer_text ?? "",
    is_default: issuer?.is_default ?? false,
  };
}

export default function IssuersPage() {
  const { issuers, suggestedTaxId, error, errorCode } = useLoaderData<typeof loader>();
  const { t, i18n } = useTranslation();
  const language = i18n.language || "es";
  const revalidator = useRevalidator();
  const apiClient = useMemo(() => ApiClient.createFromBrowser(createApiConfig()), []);
  const [editing, setEditing] = useState<Issuer | "new" | null>(null);
  const [toDelete, setToDelete] = useState<Issuer | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const active = issuers.filter((i) => !i.archived);
  const archived = issuers.filter((i) => i.archived);
  const visible = showArchived ? issuers : active;

  const patch = async (issuer: Issuer, body: Parameters<ApiClient["updateIssuer"]>[1], successKey: string) => {
    try {
      await apiClient.updateIssuer(issuer.id, body);
      showSuccessToast(t(successKey) as string);
      revalidator.revalidate();
    } catch (err) {
      showErrorToast(translateApiError(t, err, "issuers.saveError"));
    }
  };

  const handleDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await apiClient.deleteIssuer(toDelete.id);
      showSuccessToast(t("issuers.toast.deleted") as string);
      setToDelete(null);
      revalidator.revalidate();
    } catch (err) {
      showErrorToast(translateApiError(t, err, "issuers.deleteError"));
    } finally {
      setDeleting(false);
    }
  };

  if (error) {
    const key = errorCode ? `issuers.error.${errorCode}` : null;
    return (
      <Container fluid={true}>
        <ListPage>
          <ListHeader title={t("issuers.title")} />
          <p className={classes.error}>{key && t(key) !== key ? t(key) : t("issuers.loadError")}</p>
        </ListPage>
      </Container>
    );
  }

  return (
    <Container fluid={true}>
      <ListPage>
        <Link to="/invoicing" className={classes.cardMeta} style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
          <IconArrowLeft size={14} /> {t("invoices.page.title")}
        </Link>
        <ListHeader
          title={t("issuers.title")}
          summary={t("issuers.subtitle")}
          action={{ label: t("issuers.add"), onClick: () => setEditing("new") }}
        />

        {issuers.length === 0 ? (
          <ListEmpty
            icon={<IconBuildingBank size={26} stroke={1.75} />}
            title={t("issuers.emptyTitle")}
            text={t("issuers.emptyText")}
          />
        ) : (
          <div className={classes.cards}>
            {visible.map((issuer) => (
              <section key={issuer.id} className={classes.card} data-archived={issuer.archived || undefined}>
                <div className={classes.cardHead}>
                  <h2 className={classes.cardTitle}>{issuer.legal_name}</h2>
                  {issuer.is_default && <StatusPill tone="accent" size="sm">{t("issuers.default")}</StatusPill>}
                  {issuer.archived && <StatusPill size="sm">{t("issuers.archived")}</StatusPill>}
                </div>
                <p className={classes.cardMeta}>
                  {t(`issuers.type.${issuer.type}`)} · {issuer.tax_id}
                  <br />
                  {issuer.address}, {issuer.postal_code} {issuer.city} · {countryName(issuer.country, language)}
                  <br />
                  {t("issuers.invoiceCount", { count: issuer.invoice_count })}
                </p>
                {issuer.warnings.map((warning) => (
                  <p key={warning} className={classes.warning}>
                    <IconAlertTriangle size={14} />
                    <span>{t(`issuers.warning.${warning}`)}</span>
                  </p>
                ))}
                <div className={classes.cardActions}>
                  {!issuer.archived && (
                    <KitButton size="sm" variant="secondary" onClick={() => setEditing(issuer)}>
                      {t("issuers.edit")}
                    </KitButton>
                  )}
                  {!issuer.archived && !issuer.is_default && (
                    <KitButton size="sm" variant="secondary" onClick={() => patch(issuer, { is_default: true }, "issuers.toast.defaultSet")}>
                      {t("issuers.makeDefault")}
                    </KitButton>
                  )}
                  {issuer.invoice_count > 0 ? (
                    <KitButton
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        patch(issuer, { archived: !issuer.archived }, issuer.archived ? "issuers.toast.unarchived" : "issuers.toast.archived")
                      }
                    >
                      {t(issuer.archived ? "issuers.unarchive" : "issuers.archive")}
                    </KitButton>
                  ) : (
                    <KitButton size="sm" variant="secondary" onClick={() => setToDelete(issuer)}>
                      <IconTrash size={14} /> {t("issuers.delete")}
                    </KitButton>
                  )}
                </div>
              </section>
            ))}
          </div>
        )}
        {archived.length > 0 && (
          <Switch
            className={classes.toggle}
            checked={showArchived}
            onChange={(e) => setShowArchived(e.currentTarget.checked)}
            label={t("issuers.showArchived", { count: archived.length })}
          />
        )}
      </ListPage>

      <IssuerFormModal
        issuer={editing === "new" ? null : editing}
        opened={editing !== null}
        suggestedTaxId={issuers.length === 0 ? suggestedTaxId : ""}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          revalidator.revalidate();
        }}
      />
      <ConfirmModal
        opened={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={handleDelete}
        loading={deleting}
        icon={<IconTrash size={20} />}
        title={t("issuers.deleteModal.title") as string}
        body={t("issuers.deleteModal.body", { name: toDelete?.legal_name ?? "" }) as string}
        confirmLabel={t("issuers.delete") as string}
        cancelLabel={t("bookingDetails.cancel") as string}
      />
    </Container>
  );
}

/** Hints go under the input, so the inputs of a row stay aligned whether or not they have one. */
const HINT_BELOW: ("label" | "input" | "description" | "error")[] = ["label", "input", "description", "error"];

function IssuerFormModal({
  issuer,
  opened,
  suggestedTaxId,
  onClose,
  onSaved,
}: {
  issuer: Issuer | null;
  opened: boolean;
  suggestedTaxId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language || "es";
  const countries = useMemo(() => countryOptions(language), [language]);
  const apiClient = useMemo(() => ApiClient.createFromBrowser(createApiConfig()), []);
  const [form, setForm] = useState<FormState>(() => formFrom(issuer, suggestedTaxId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastKey, setLastKey] = useState<string | null>(null);

  // Reset the form each time the modal opens for another issuer.
  const key = opened ? (issuer?.id ?? "new") : null;
  if (key !== lastKey) {
    setLastKey(key);
    if (key) {
      setForm(formFrom(issuer, suggestedTaxId));
      setError(null);
    }
  }

  const set = <K extends keyof FormState>(field: K, value: FormState[K]) => setForm((f) => ({ ...f, [field]: value }));
  const text = (field: keyof FormState, label: string, props: { maxLength?: number; disabled?: boolean; description?: string } = {}) => (
    <TextInput
      classNames={kitInputClassNames}
      inputWrapperOrder={HINT_BELOW}
      label={label}
      value={form[field] as string}
      onChange={(e) => set(field, e.currentTarget.value as never)}
      {...props}
    />
  );

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    const body: IssuerRequest = {
      legal_name: form.legal_name,
      tax_id: form.tax_id,
      vat_number: form.vat_number,
      address: form.address,
      postal_code: form.postal_code,
      // Spain picks the province and municipality from the lists; elsewhere the city is text.
      ...(form.country === "ES"
        ? { province_id: form.province_id, city_id: form.city_id }
        : { city: form.city, province: "" }),
      country: form.country,
      email: form.email,
      phone: form.phone,
      footer_text: form.footer_text,
    };
    try {
      if (issuer) {
        // The tax ID can't be sent once locked, even unchanged.
        const { tax_id, ...rest } = body;
        await apiClient.updateIssuer(issuer.id, issuer.tax_id_locked ? rest : body);
      } else {
        // Optional fields are omitted rather than sent empty.
        const created = Object.fromEntries(
          Object.entries(body).filter(([, value]) => typeof value !== "string" || value.trim() !== ""),
        ) as IssuerRequest;
        await apiClient.createIssuer({ ...created, is_default: form.is_default || undefined });
      }
      showSuccessToast(t(issuer ? "issuers.toast.updated" : "issuers.toast.created") as string);
      onSaved();
    } catch (err) {
      setError(translateApiError(t, err, "issuers.saveError"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal {...kitModalProps} opened={opened} onClose={saving ? () => {} : onClose} size={640}>
      <div className={modalClasses.body}>
        <ModalHead
          title={t(issuer ? "issuers.editTitle" : "issuers.newTitle") as string}
          subtitle={t("issuers.formSubtitle") as string}
          onClose={saving ? undefined : onClose}
        />
        <div className={modalClasses.form}>
          {text("legal_name", t("issuers.field.legalName") as string, { maxLength: 200 })}
          <div className={classes.fieldRow} style={{ gridTemplateColumns: "1fr 1fr" }}>
            {text("tax_id", t("issuers.field.taxId") as string, {
              maxLength: 30,
              disabled: issuer?.tax_id_locked,
              description: issuer?.tax_id_locked ? (t("issuers.taxIdLocked") as string) : undefined,
            })}
            {text("vat_number", t("issuers.field.vatNumber") as string, { maxLength: 30 })}
          </div>
          <Select
            classNames={kitInputClassNames}
            label={t("issuers.field.country") as string}
            value={form.country}
            searchable
            allowDeselect={false}
            comboboxProps={{ withinPortal: false }}
            data={countries}
            onChange={(value) =>
              setForm((f) => ({ ...f, country: value ?? "ES", province_id: "", city_id: "", city: "", province: "" }))
            }
          />
          {text("address", t("issuers.field.address") as string, { maxLength: 300 })}
          <div
            className={classes.fieldRow}
            style={{ gridTemplateColumns: form.country === "ES" ? "1fr 1.4fr 1.6fr" : "1fr 2fr" }}
          >
            {text("postal_code", t("issuers.field.postalCode") as string, { maxLength: 20 })}
            {/* The same province and municipality pickers as properties and check-in. */}
            <GeoLocationSelect
              countryCode={form.country === "ES" ? SPAIN_ALPHA3 : form.country}
              provinceId={form.province_id || null}
              cityId={form.city_id || null}
              cityText={form.city}
              onChangeCountry={() => {}}
              onChangeProvince={(id) => setForm((f) => ({ ...f, province_id: id ?? "", city_id: "" }))}
              onChangeCity={(id) => set("city_id", id ?? "")}
              onChangeCityText={(value) => set("city", value)}
              hideCountry
              classNames={kitInputClassNames}
              comboboxProps={{ withinPortal: false }}
              labels={{
                country: t("issuers.field.country") as string,
                countryPlaceholder: "",
                province: t("issuers.field.province") as string,
                provincePlaceholder: t("propertiesNew.fieldProvincePlaceholder") as string,
                city: t("issuers.field.city") as string,
                cityPlaceholder: t("propertiesNew.fieldCityPlaceholder") as string,
              }}
            />
          </div>
          <div className={classes.fieldRow} style={{ gridTemplateColumns: "1fr 1fr" }}>
            {text("email", t("issuers.field.email") as string, { maxLength: 200 })}
            {text("phone", t("issuers.field.phone") as string, { maxLength: 50 })}
          </div>
          <Textarea
            classNames={kitInputClassNames}
            label={t("issuers.field.footerText") as string}
            description={t("issuers.field.footerTextHelp") as string}
            inputWrapperOrder={HINT_BELOW}
            value={form.footer_text}
            maxLength={500}
            autosize
            minRows={2}
            onChange={(e) => set("footer_text", e.currentTarget.value)}
          />
          {!issuer && (
            <Switch
              checked={form.is_default}
              onChange={(e) => set("is_default", e.currentTarget.checked)}
              label={t("issuers.field.isDefault") as string}
            />
          )}
          {error && (
            <p className={modalClasses.formError} role="alert">
              {error}
            </p>
          )}
        </div>
        <div className={modalClasses.footer}>
          <KitButton variant="secondary" onClick={onClose} disabled={saving}>
            {t("bookingDetails.cancel")}
          </KitButton>
          <KitButton onClick={handleSave} loading={saving}>
            {t("issuers.save")}
          </KitButton>
        </div>
      </div>
    </Modal>
  );
}
