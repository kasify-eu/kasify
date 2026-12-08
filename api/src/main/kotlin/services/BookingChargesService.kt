package eu.kasify.services

import eu.kasify.db.BookingChargesRepository
import eu.kasify.db.BookingsRepository
import eu.kasify.db.PropertiesRepository
import eu.kasify.db.TaxRatesRepository
import eu.kasify.db.model.BookingChannel
import eu.kasify.db.model.BookingLineType
import eu.kasify.db.model.BookingStatus
import eu.kasify.db.model.TaxCategory
import eu.kasify.db.model.TaxExemptionReason
import eu.kasify.db.model.TaxTreatment
import eu.kasify.model.Booking
import eu.kasify.model.BookingChargeLine
import eu.kasify.model.BookingCharges
import eu.kasify.model.DEFAULT_CURRENCY
import eu.kasify.model.Property
import eu.kasify.model.TaxRateLookup
import eu.kasify.model.api.BookingChargesWarning
import eu.kasify.model.api.RevenueMonth
import eu.kasify.model.api.RevenueReport
import eu.kasify.model.api.RevenueTotals
import eu.kasify.model.api.TaxSummaryEntry
import eu.kasify.model.api.requests.BookingChargesRequest
import eu.kasify.routes.Errors
import eu.kasify.routes.exceptions.BadParamRequestException
import eu.kasify.routes.exceptions.ConflictException
import eu.kasify.routes.exceptions.NotFoundException
import eu.kasify.services.tax.LineTaxDecision
import eu.kasify.services.tax.LineTaxInput
import eu.kasify.services.tax.StayFacts
import eu.kasify.services.tax.TaxCalculator
import eu.kasify.services.tax.TaxTreatmentResolver
import io.github.oshai.kotlinlogging.KotlinLogging
import java.math.BigDecimal
import java.time.LocalDate
import java.time.YearMonth
import java.time.temporal.ChronoUnit
import kotlin.math.abs
import kotlin.uuid.Uuid

private val logger = KotlinLogging.logger {}

/** Computed charges plus the non-blocking warnings that go with them. */
data class ChargesResult(
    val charges: BookingCharges,
    val warnings: List<BookingChargesWarning>,
)

/**
 * Booking charges and their VAT (specs/booking-charges.md). Validates a request, decides each
 * line's treatment and rate ([TaxTreatmentResolver]), splits base and tax ([TaxCalculator]), sums
 * the header and saves header + lines in one transaction. Also recalculates saved charges when a
 * booking's dates change, and builds the revenue report.
 */
class BookingChargesService(
    private val chargesRepository: BookingChargesRepository = BookingChargesRepository(),
    private val taxRatesRepository: TaxRatesRepository = TaxRatesRepository(),
    private val bookingsRepository: BookingsRepository = BookingsRepository(),
    private val propertiesRepository: PropertiesRepository = PropertiesRepository(),
) {
    suspend fun get(bookingId: Uuid): ChargesResult? {
        val charges = chargesRepository.get(bookingId) ?: return null
        val property = bookingsRepository.getBooking(bookingId)?.let { propertiesRepository.getProperty(it.propertyId) }
        return ChargesResult(charges, property?.let { warningsFor(charges.lines, it) }.orEmpty())
    }

    /** Header (no lines) of each booking that has charges: for booking lists. */
    suspend fun getHeaders(bookingIds: Collection<Uuid>): Map<Uuid, BookingCharges> = chargesRepository.getHeaders(bookingIds)

    /**
     * Computes the charges of [request] without saving them (CHG-005). Locked charges too: nothing
     * is saved, and the invoice screen needs the VAT of corrected lines while rectifying.
     */
    suspend fun preview(
        booking: Booking,
        property: Property,
        request: BookingChargesRequest,
        userId: Uuid,
    ): ChargesResult = compute(booking, property, request, userId, existing = chargesRepository.get(booking.id), ignoreLock = true)

    /**
     * Computes corrected charges for a rectifying invoice (INV-007): same rules as [save], but the
     * charges may be locked, and nothing is saved (the invoicing transaction saves them).
     */
    suspend fun computeForRectification(
        booking: Booking,
        property: Property,
        request: BookingChargesRequest,
        userId: Uuid,
    ): ChargesResult = compute(booking, property, request, userId, chargesRepository.get(booking.id), ignoreLock = true)

    /** Creates or replaces the charges of a booking with [request] (CHG-002). */
    suspend fun save(
        booking: Booking,
        property: Property,
        request: BookingChargesRequest,
        userId: Uuid,
    ): ChargesResult {
        val existing = chargesRepository.get(booking.id)
        val result = compute(booking, property, request, userId, existing)
        return result.copy(charges = chargesRepository.replace(result.charges))
    }

    /** Deletes the charges of a booking (CHG-002). */
    suspend fun delete(booking: Booking) {
        val existing =
            chargesRepository.get(booking.id)
                ?: throw NotFoundException(Errors.ERROR_BOOKING_CHARGES_NOT_FOUND, code = Errors.CODE_BOOKING_CHARGES_NOT_FOUND)
        requireNotLocked(existing)
        chargesRepository.delete(booking.id)
    }

    /**
     * Recalculates a booking's saved charges after its dates changed (CHG-007): same lines, same
     * categories and owner-chosen treatments, rates looked up again for the new tax point date
     * (the new check-in unless the owner fixed it). Locked charges are left alone. Best-effort: a
     * failure is logged and never undoes the date change.
     *
     * What the owner chose for the old dates and no longer fits the new ones goes back to automatic,
     * so the charges never keep the old dates' VAT: a fixed tax point date now more than
     * [MAX_TAX_POINT_DAYS_FROM_CHECKIN] days from the check-in, and a line forced taxable whose
     * category isn't taxed yet on the new tax point date.
     */
    suspend fun recalculateAfterDateChange(bookingId: Uuid) {
        try {
            val existing = chargesRepository.get(bookingId) ?: return
            if (existing.isLocked) return
            val booking = bookingsRepository.getBooking(bookingId) ?: return
            val property = propertiesRepository.getProperty(booking.propertyId) ?: return
            val keepTaxPointDate =
                existing.taxPointDateOverridden && isTaxPointDateInRange(existing.taxPointDate, booking.from)
            if (existing.taxPointDateOverridden && !keepTaxPointDate) {
                logger.warn {
                    "Booking $bookingId: tax point date ${existing.taxPointDate} is too far from the new check-in " +
                        "${booking.from}; it follows the check-in again"
                }
            }
            val taxPointDate = if (keepTaxPointDate) existing.taxPointDate else booking.from
            val lines =
                computeLines(
                    specs =
                        existing.lines.map {
                            LineSpec(
                                type = it.type,
                                description = it.description,
                                unitPriceCents = it.unitPriceCents,
                                quantity = it.quantity,
                                priceIncludesTax = it.priceIncludesTax,
                                category = it.taxCategory,
                                manualTreatment = if (it.overridden) it.treatment else null,
                                manualExemptionReason = if (it.overridden) it.exemptionReason else null,
                            )
                        },
                    booking = booking,
                    property = property,
                    taxPointDate = taxPointDate,
                    dropUnappliableTaxable = true,
                )
            chargesRepository.replace(
                withTotals(existing.copy(taxPointDate = taxPointDate, taxPointDateOverridden = keepTaxPointDate), lines),
            )
        } catch (e: Exception) {
            logger.error(e) { "Failed to recalculate the charges of booking $bookingId after a date change" }
        }
    }

    /** Revenue and VAT per month of tax point date for the owner's properties (CHG-008). */
    suspend fun revenueReport(
        accountId: Uuid,
        propertyId: Uuid?,
        from: LocalDate,
        to: LocalDate,
    ): RevenueReport {
        val rows = chargesRepository.listForRevenue(accountId, propertyId, from, to)
        val (cancelled, active) = rows.partition { it.status == BookingStatus.Cancelled }
        val months =
            active
                .groupBy { YearMonth.from(it.charges.taxPointDate) }
                .toSortedMap()
                .map { (month, group) ->
                    val charges = group.map { it.charges }
                    val lines = charges.flatMap { it.lines }
                    RevenueMonth(
                        month = month.toString(),
                        bookings = charges.size,
                        totalCents = charges.sumOf { it.totalCents },
                        baseCents = charges.sumOf { it.baseCents },
                        taxCents = charges.sumOf { it.taxCents },
                        exemptTotalCents = lines.filter { it.treatment == TaxTreatment.Exempt }.sumOf { it.amountCents },
                        extrasTotalCents = lines.filter { it.type == BookingLineType.Extra }.sumOf { it.amountCents },
                        byRate = TaxSummaryEntry.summarize(lines),
                        platformCommissionCents = charges.sumOf { it.platformCommissionCents ?: 0 },
                    )
                }
        val missing =
            chargesRepository
                .listRevenueCandidates(accountId, propertyId, from, to)
                .count {
                    !it.hasCharges &&
                        it.status == BookingStatus.Confirmed &&
                        it.channel != BookingChannel.Owner &&
                        !it.checkIn.isBefore(from) &&
                        !it.checkIn.isAfter(to)
                }
        return RevenueReport(
            currency = DEFAULT_CURRENCY,
            months = months,
            totals = totalsOf(active.map { it.charges }),
            cancelled = totalsOf(cancelled.map { it.charges }),
            missingCharges = missing,
        )
    }

    private fun totalsOf(charges: List<BookingCharges>) =
        RevenueTotals(
            bookings = charges.size,
            totalCents = charges.sumOf { it.totalCents },
            baseCents = charges.sumOf { it.baseCents },
            taxCents = charges.sumOf { it.taxCents },
        )

    private suspend fun compute(
        booking: Booking,
        property: Property,
        request: BookingChargesRequest,
        userId: Uuid,
        existing: BookingCharges?,
        ignoreLock: Boolean = false,
    ): ChargesResult {
        if (booking.channel == BookingChannel.Owner) {
            throw ConflictException(Errors.ERROR_BOOKING_CHARGES_OWNER_STAY, code = Errors.CODE_BOOKING_CHARGES_OWNER_STAY)
        }
        if (!ignoreLock) existing?.let { requireNotLocked(it) }
        if (property.currency != DEFAULT_CURRENCY) {
            throw BadParamRequestException(
                Errors.ERROR_BOOKING_CHARGES_UNSUPPORTED_CURRENCY,
                code = Errors.CODE_BOOKING_CHARGES_UNSUPPORTED_CURRENCY,
            )
        }
        validate(request, booking)

        val taxPointDate = request.taxPointDate ?: booking.from
        val lines =
            computeLines(
                specs =
                    request.lines.map { line ->
                        LineSpec(
                            type = line.type,
                            description = line.description?.trim()?.ifEmpty { null },
                            unitPriceCents = line.unitPriceCents,
                            quantity = line.quantity,
                            priceIncludesTax = line.priceIncludesTax,
                            category = line.taxCategory ?: line.type.defaultCategory,
                            manualTreatment = line.treatment,
                            manualExemptionReason = line.exemptionReason,
                        )
                    },
                booking = booking,
                property = property,
                taxPointDate = taxPointDate,
            )
        if (lines.sumOf { it.amountCents } > MAX_AMOUNT_CENTS) {
            throw BadParamRequestException(
                Errors.ERROR_BOOKING_CHARGES_TOTAL_TOO_HIGH.format(MAX_AMOUNT_CENTS),
                code = Errors.CODE_BOOKING_CHARGES_INVALID,
            )
        }
        val header =
            BookingCharges(
                bookingId = booking.id,
                currency = property.currency,
                totalCents = 0,
                baseCents = 0,
                taxCents = 0,
                taxPointDate = taxPointDate,
                taxPointDateOverridden = request.taxPointDate != null,
                platformCommissionCents = request.platformCommissionCents,
                lockedAt = null,
                updatedBy = userId,
                createdAt = existing?.createdAt,
                updatedAt = existing?.updatedAt,
            )
        return ChargesResult(withTotals(header, lines), warningsFor(lines, property))
    }

    private fun withTotals(
        header: BookingCharges,
        lines: List<BookingChargeLine>,
    ): BookingCharges =
        header.copy(
            totalCents = lines.sumOf { it.amountCents },
            baseCents = lines.sumOf { it.baseCents },
            taxCents = lines.sumOf { it.taxCents },
            lines = lines,
        )

    private data class LineSpec(
        val type: BookingLineType,
        val description: String?,
        val unitPriceCents: Long,
        val quantity: Int,
        val priceIncludesTax: Boolean,
        val category: TaxCategory,
        val manualTreatment: TaxTreatment?,
        val manualExemptionReason: TaxExemptionReason?,
    ) {
        // quantity × unit price: the amount with VAT included, or the base when VAT goes on top.
        val enteredCents: Long get() = unitPriceCents * quantity
    }

    /**
     * Decides the VAT of each line. With [dropUnappliableTaxable] (recalculations), a line forced
     * taxable whose category isn't taxed yet on [taxPointDate] goes back to automatic instead of
     * failing.
     */
    private suspend fun computeLines(
        specs: List<LineSpec>,
        booking: Booking,
        property: Property,
        taxPointDate: LocalDate,
        dropUnappliableTaxable: Boolean = false,
    ): List<BookingChargeLine> {
        val stay =
            StayFacts(
                nights = ChronoUnit.DAYS.between(booking.from, booking.to),
                providesHotelServices = property.providesHotelServices,
            )
        val lookups = mutableMapOf<TaxCategory, TaxRateLookup>()
        for (category in specs.map { it.category }.distinct()) {
            lookups[category] = taxRatesRepository.findRate(property.countryId, property.taxRegionCode, category, taxPointDate)
        }
        return specs.mapIndexed { index, original ->
            var spec = original
            var decision =
                TaxTreatmentResolver.resolve(
                    LineTaxInput(spec.type, spec.category, spec.manualTreatment, spec.manualExemptionReason),
                    stay,
                ) { lookups.getValue(it) }
            if (decision == LineTaxDecision.NotTaxedOnDate && dropUnappliableTaxable) {
                logger.warn {
                    "Booking ${booking.id}: line ${index + 1} was forced taxable, but ${spec.category.dbValue} isn't taxed " +
                        "on $taxPointDate; it goes back to automatic"
                }
                spec = spec.copy(manualTreatment = null, manualExemptionReason = null)
                decision =
                    TaxTreatmentResolver.resolve(LineTaxInput(spec.type, spec.category), stay) { lookups.getValue(it) }
            }
            when (decision) {
                is LineTaxDecision.Taxable -> {
                    val split =
                        if (spec.priceIncludesTax) {
                            TaxCalculator.split(spec.enteredCents, decision.rate.rate)
                        } else {
                            TaxCalculator.addTax(spec.enteredCents, decision.rate.rate)
                        }
                    BookingChargeLine(
                        position = index + 1,
                        type = spec.type,
                        description = spec.description,
                        amountCents = split.baseCents + split.taxCents,
                        quantity = spec.quantity,
                        unitPriceCents = spec.unitPriceCents,
                        priceIncludesTax = spec.priceIncludesTax,
                        treatment = TaxTreatment.Taxable,
                        exemptionReason = null,
                        taxCategory = spec.category,
                        overridden = spec.manualTreatment != null,
                        taxRateId = decision.rate.id,
                        taxRegime = decision.rate.regime,
                        taxRate = decision.rate.rate,
                        baseCents = split.baseCents,
                        taxCents = split.taxCents,
                    )
                }
                is LineTaxDecision.Exempt ->
                    BookingChargeLine(
                        position = index + 1,
                        type = spec.type,
                        description = spec.description,
                        amountCents = spec.enteredCents,
                        quantity = spec.quantity,
                        unitPriceCents = spec.unitPriceCents,
                        priceIncludesTax = spec.priceIncludesTax,
                        treatment = TaxTreatment.Exempt,
                        exemptionReason = decision.reason,
                        taxCategory = spec.category,
                        overridden = spec.manualTreatment != null,
                        taxRateId = null,
                        taxRegime = null,
                        taxRate = BigDecimal.ZERO.setScale(2),
                        baseCents = spec.enteredCents,
                        taxCents = 0,
                    )
                LineTaxDecision.NoTaxRate ->
                    throw ConflictException(
                        if (property.taxRegionCode != null) {
                            Errors.ERROR_BOOKING_CHARGES_NO_TAX_RATE_SPECIAL_REGION
                        } else {
                            Errors.ERROR_BOOKING_CHARGES_NO_TAX_RATE
                        },
                        code = Errors.CODE_BOOKING_CHARGES_NO_TAX_RATE,
                    )
                LineTaxDecision.NotTaxedOnDate ->
                    throw ConflictException(
                        Errors.ERROR_BOOKING_CHARGES_NOT_TAXED_ON_DATE,
                        code = Errors.CODE_BOOKING_CHARGES_NOT_TAXED_ON_DATE,
                    )
            }
        }
    }

    /** Hints about hotel services (CHG-006). Never change the treatment. */
    private fun warningsFor(
        lines: List<BookingChargeLine>,
        property: Property,
    ): List<BookingChargesWarning> {
        if (property.providesHotelServices || lines.none { it.type == BookingLineType.StayCleaning }) return emptyList()
        val stayIsLongStay =
            lines.any { it.type == BookingLineType.Stay && it.exemptionReason == TaxExemptionReason.LongStay }
        return listOf(
            if (stayIsLongStay) {
                BookingChargesWarning.HotelServicesSuggested
            } else {
                BookingChargesWarning.StayCleaningWithoutHotelServices
            },
        )
    }

    private fun requireNotLocked(charges: BookingCharges) {
        if (charges.isLocked) {
            throw ConflictException(Errors.ERROR_BOOKING_CHARGES_LOCKED, code = Errors.CODE_BOOKING_CHARGES_LOCKED)
        }
    }

    private fun validate(
        request: BookingChargesRequest,
        booking: Booking,
    ) {
        fun invalid(message: String): Nothing = throw BadParamRequestException(message, code = Errors.CODE_BOOKING_CHARGES_INVALID)

        val lines = request.lines
        if (lines.isEmpty() || lines.size > MAX_LINES) invalid("Charges need between 1 and $MAX_LINES lines")
        if (lines.count { it.type == BookingLineType.Stay } != 1) {
            throw BadParamRequestException(
                Errors.ERROR_BOOKING_CHARGES_STAY_LINE_REQUIRED,
                code = Errors.CODE_BOOKING_CHARGES_STAY_LINE_REQUIRED,
            )
        }
        if (lines.count { it.type == BookingLineType.TouristTax } > 1) {
            throw BadParamRequestException(
                Errors.ERROR_BOOKING_CHARGES_DUPLICATE_LINE_TYPE,
                code = Errors.CODE_BOOKING_CHARGES_DUPLICATE_LINE_TYPE,
            )
        }
        lines.forEach { line ->
            if (line.unitPriceCents !in 0..MAX_AMOUNT_CENTS) invalid("unit_price_cents must be between 0 and $MAX_AMOUNT_CENTS")
            if (line.quantity !in 1..MAX_QUANTITY) invalid("quantity must be between 1 and $MAX_QUANTITY")
            if (line.unitPriceCents * line.quantity > MAX_AMOUNT_CENTS) {
                invalid("quantity × unit_price_cents must not exceed $MAX_AMOUNT_CENTS")
            }
            if (line.type == BookingLineType.Extra && line.description.isNullOrBlank()) {
                throw BadParamRequestException(
                    Errors.ERROR_BOOKING_CHARGES_DESCRIPTION_REQUIRED,
                    code = Errors.CODE_BOOKING_CHARGES_DESCRIPTION_REQUIRED,
                )
            }
            if ((line.description?.trim()?.length ?: 0) > MAX_DESCRIPTION_LENGTH) {
                invalid("description must not exceed $MAX_DESCRIPTION_LENGTH characters")
            }
            if ((line.treatment == TaxTreatment.Exempt) != (line.exemptionReason != null)) {
                throw BadParamRequestException(
                    Errors.ERROR_BOOKING_CHARGES_EXEMPTION_REASON_REQUIRED,
                    code = Errors.CODE_BOOKING_CHARGES_EXEMPTION_REASON_REQUIRED,
                )
            }
            // Sending the fixed category itself is fine, so a client can send back what it read.
            if (line.type.hasFixedCategory && line.taxCategory != null && line.taxCategory != line.type.defaultCategory) {
                throw BadParamRequestException(
                    Errors.ERROR_BOOKING_CHARGES_CATEGORY_FIXED_FOR_TYPE,
                    code = Errors.CODE_BOOKING_CHARGES_CATEGORY_FIXED_FOR_TYPE,
                )
            }
        }
        // As entered; the total with VAT on top is checked again once computed.
        if (lines.sumOf { it.unitPriceCents * it.quantity } > MAX_AMOUNT_CENTS) {
            invalid(Errors.ERROR_BOOKING_CHARGES_TOTAL_TOO_HIGH.format(MAX_AMOUNT_CENTS))
        }
        request.platformCommissionCents?.let {
            if (it !in 0..MAX_AMOUNT_CENTS) invalid("platform_commission_cents must be between 0 and $MAX_AMOUNT_CENTS")
        }
        request.taxPointDate?.let {
            if (!isTaxPointDateInRange(it, booking.from)) invalid("tax_point_date must be within a year of the check-in date")
        }
    }

    private fun isTaxPointDateInRange(
        taxPointDate: LocalDate,
        checkIn: LocalDate,
    ): Boolean = abs(ChronoUnit.DAYS.between(checkIn, taxPointDate)) <= MAX_TAX_POINT_DAYS_FROM_CHECKIN

    companion object {
        const val MAX_LINES = 50
        const val MAX_QUANTITY = 9999
        const val MAX_AMOUNT_CENTS = 10_000_000L
        const val MAX_DESCRIPTION_LENGTH = 200
        const val MAX_TAX_POINT_DAYS_FROM_CHECKIN = 365L
    }
}
