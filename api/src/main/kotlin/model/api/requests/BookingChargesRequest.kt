package eu.kasify.model.api.requests

import eu.kasify.db.model.BookingLineType
import eu.kasify.db.model.TaxCategory
import eu.kasify.db.model.TaxExemptionReason
import eu.kasify.db.model.TaxTreatment
import eu.kasify.serialization.JavaLocalDateSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.time.LocalDate

/**
 * Body of `PUT /v1/bookings/{id}/charges` and `POST …/charges/preview`: all the lines of a booking,
 * which replace the saved ones. The array order is the line position. Validated by
 * `BookingChargesService` (CHG-002), which returns a specific `booking_charges.*` code per rule.
 */
@Serializable
data class BookingChargesRequest(
    val lines: List<BookingChargeLineRequest> = emptyList(),
    // Informative: the channel's commission, to show the net payout. Doesn't affect the VAT.
    @SerialName("platform_commission_cents")
    val platformCommissionCents: Long? = null,
    // Tax point date. Null = the check-in date, which then follows date changes.
    @Serializable(with = JavaLocalDateSerializer::class)
    @SerialName("tax_point_date")
    val taxPointDate: LocalDate? = null,
)

@Serializable
data class BookingChargeLineRequest(
    val type: BookingLineType,
    // Tax included.
    @SerialName("amount_cents")
    val amountCents: Long,
    // Required on `extra` lines.
    val description: String? = null,
    // Optional. Defaults by type; `stay` and `tourist_tax` only accept accommodation_and_services.
    @SerialName("tax_category")
    val taxCategory: TaxCategory? = null,
    // Optional. Set = the owner chooses the treatment (the line becomes `overridden`).
    val treatment: TaxTreatment? = null,
    // Required when treatment is `exempt`, not allowed otherwise.
    @SerialName("exemption_reason")
    val exemptionReason: TaxExemptionReason? = null,
)
