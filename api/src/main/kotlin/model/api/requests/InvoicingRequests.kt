package eu.kasify.model.api.requests

import eu.kasify.db.model.InvoiceType
import eu.kasify.db.model.RectificationReason
import eu.kasify.model.api.InvoiceRecipient
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlin.uuid.Uuid

/**
 * Body of `POST /v1/issuers` (INV-001). Countries are ISO 3166-1 alpha-2 codes. A Spanish address
 * takes `province_id` and `city_id` from `/v1/geo` (their names fill `province` and `city`); other
 * countries take `city` and an optional `province` as text.
 */
@Serializable
data class IssuerRequest(
    @SerialName("legal_name")
    val legalName: String,
    @SerialName("tax_id")
    val taxId: String,
    @SerialName("vat_number")
    val vatNumber: String? = null,
    val address: String,
    @SerialName("postal_code")
    val postalCode: String,
    val city: String? = null,
    val province: String? = null,
    @SerialName("province_id")
    val provinceId: Uuid? = null,
    @SerialName("city_id")
    val cityId: Uuid? = null,
    // Country of the fiscal address.
    val country: String,
    val email: String? = null,
    val phone: String? = null,
    @SerialName("footer_text")
    val footerText: String? = null,
    // The account's first issuer is always the default.
    @SerialName("is_default")
    val isDefault: Boolean? = null,
)

/**
 * Body of `PATCH /v1/issuers/{id}`. Omitted fields are left unchanged; an empty string clears an
 * optional text field. `tax_id` can't change once the issuer has invoices (INV-001).
 */
@Serializable
data class IssuerPatch(
    @SerialName("legal_name")
    val legalName: String? = null,
    @SerialName("tax_id")
    val taxId: String? = null,
    @SerialName("vat_number")
    val vatNumber: String? = null,
    val address: String? = null,
    @SerialName("postal_code")
    val postalCode: String? = null,
    val city: String? = null,
    val province: String? = null,
    @SerialName("province_id")
    val provinceId: Uuid? = null,
    @SerialName("city_id")
    val cityId: Uuid? = null,
    val country: String? = null,
    val email: String? = null,
    val phone: String? = null,
    @SerialName("footer_text")
    val footerText: String? = null,
    // Only `true`: makes this the default and unsets the previous one.
    @SerialName("is_default")
    val isDefault: Boolean? = null,
    val archived: Boolean? = null,
)

/** Body of `POST /v1/bookings/{id}/invoices` and its preview (INV-003). */
@Serializable
data class IssueInvoiceRequest(
    // Omitted: complete when the total is over 400 € or a recipient is given, else simplified.
    val type: InvoiceType? = null,
    val recipient: InvoiceRecipient? = null,
    // Printed on the invoice, e.g. "Paid through Airbnb".
    val notes: String? = null,
    // Legal reference printed for exempt lines whose reason is `other`.
    @SerialName("exemption_note")
    val exemptionNote: String? = null,
    // Optional: the booking's charges as edited on the invoice screen, validated as in CHG-002.
    // Issuing saves them (locked) in the same transaction; the preview only uses them.
    val charges: BookingChargesRequest? = null,
)

/** Body of `POST /v1/invoices/{id}/rectifications` and its preview (INV-007). */
@Serializable
data class RectifyInvoiceRequest(
    val reason: RectificationReason,
    // Required with `other`.
    val note: String? = null,
    // The corrected charges: required with `amounts_changed`, allowed with `other`.
    val charges: BookingChargesRequest? = null,
    // The corrected recipient: required with `recipient_changed`, allowed with `other`.
    val recipient: InvoiceRecipient? = null,
    val notes: String? = null,
    @SerialName("exemption_note")
    val exemptionNote: String? = null,
)
