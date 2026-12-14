package eu.kasify.model.api

import eu.kasify.db.model.BookingChannel
import eu.kasify.db.model.DbValueEnum
import eu.kasify.db.model.IssuerType
import eu.kasify.serialization.JavaLocalDateSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.time.LocalDate

/*
 * The parties of an invoice as copied into it when it's issued (INV-004). Stored as JSONB on the
 * invoice and returned as is: a later edit of the issuer, the guest or the booking never reaches
 * an issued invoice.
 */

/** Kind of tax identification, with the same values VERI*FACTU uses for foreign IDs (IDType). */
@Serializable
enum class TaxIdType(
    // Its value in the `tax_id_type` Postgres enum: the same as in JSON.
    override val dbValue: String,
) : DbValueEnum {
    // Spanish NIF / NIE.
    @SerialName("nif")
    Nif("nif"),

    // VAT number of another EU country (02).
    @SerialName("vat_number")
    VatNumber("vat_number"),

    // Passport (03).
    @SerialName("passport")
    Passport("passport"),

    // Official ID document of the country of residence (04).
    @SerialName("national_id")
    NationalId("national_id"),

    // Certificate of residence (05).
    @SerialName("residence_certificate")
    ResidenceCertificate("residence_certificate"),

    // Other supporting document (06).
    @SerialName("other")
    Other("other"),
}

@Serializable
data class TaxId(
    val type: TaxIdType,
    val number: String,
    // ISO 3166-1 alpha-2 of the issuing country.
    val country: String,
)

/** Whether the recipient is a person or a company. */
@Serializable
enum class RecipientKind(
    // Its value in the `recipient_kind` Postgres enum: the same as in JSON.
    override val dbValue: String,
) : DbValueEnum {
    @SerialName("person")
    Person("person"),

    @SerialName("company")
    Company("company"),
}

/** Who the invoice is addressed to. */
@Serializable
data class InvoiceRecipient(
    val kind: RecipientKind,
    val name: String,
    @SerialName("tax_id")
    val taxId: TaxId? = null,
    val address: String? = null,
    @SerialName("postal_code")
    val postalCode: String? = null,
    val city: String? = null,
    val province: String? = null,
    // ISO 3166-1 alpha-2.
    val country: String? = null,
) {
    /** Name and full address: what a complete invoice needs at least (INV-003). */
    val hasNameAndAddress: Boolean
        get() =
            name.isNotBlank() &&
                !address.isNullOrBlank() &&
                !postalCode.isNullOrBlank() &&
                !city.isNullOrBlank() &&
                !country.isNullOrBlank()

    /** True when nothing but whitespace was sent. */
    val isBlank: Boolean
        get() =
            name.isBlank() &&
                taxId == null &&
                address.isNullOrBlank() &&
                postalCode.isNullOrBlank() &&
                city.isNullOrBlank() &&
                country.isNullOrBlank()
}

/** The issuer as printed on an invoice. */
@Serializable
data class InvoiceIssuerSnapshot(
    val type: IssuerType,
    @SerialName("legal_name")
    val legalName: String,
    @SerialName("tax_id")
    val taxId: String,
    @SerialName("vat_number")
    val vatNumber: String? = null,
    val address: String,
    @SerialName("postal_code")
    val postalCode: String,
    val city: String,
    val province: String? = null,
    // ISO 3166-1 alpha-2 and the country's Spanish and English names.
    val country: String,
    @SerialName("country_name_es")
    val countryNameEs: String,
    @SerialName("country_name_en")
    val countryNameEn: String,
    val email: String? = null,
    val phone: String? = null,
    @SerialName("footer_text")
    val footerText: String? = null,
)

/** The booking as described on an invoice. */
@Serializable
data class InvoiceBookingSnapshot(
    @SerialName("property_name")
    val propertyName: String,
    @SerialName("property_address")
    val propertyAddress: String,
    @SerialName("property_postal_code")
    val propertyPostalCode: String,
    @SerialName("property_city")
    val propertyCity: String,
    @SerialName("tourist_license_number")
    val touristLicenseNumber: String? = null,
    @Serializable(with = JavaLocalDateSerializer::class)
    @SerialName("check_in")
    val checkIn: LocalDate,
    @Serializable(with = JavaLocalDateSerializer::class)
    @SerialName("check_out")
    val checkOut: LocalDate,
    val nights: Long,
    val channel: BookingChannel,
    // The booking's id in its channel (Airbnb code, Booking.com number…).
    @SerialName("channel_reference")
    val channelReference: String,
)
