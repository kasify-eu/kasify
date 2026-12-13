package eu.kasify.services.invoicing

import eu.kasify.db.BookingChargesRepository
import eu.kasify.db.GeoRepository
import eu.kasify.db.GuestsRepository
import eu.kasify.db.InvoiceFilter
import eu.kasify.db.InvoiceRequestsRepository
import eu.kasify.db.InvoicesRepository
import eu.kasify.db.IssuersRepository
import eu.kasify.db.RenderedDocument
import eu.kasify.db.StaleInvoiceChainException
import eu.kasify.db.model.BookingChannel
import eu.kasify.db.model.InvoiceKind
import eu.kasify.db.model.InvoiceRequestChoice
import eu.kasify.db.model.InvoiceType
import eu.kasify.db.model.RectificationReason
import eu.kasify.model.Booking
import eu.kasify.model.BookingCharges
import eu.kasify.model.Invoice
import eu.kasify.model.InvoiceDraft
import eu.kasify.model.InvoiceRequest
import eu.kasify.model.Issuer
import eu.kasify.model.Property
import eu.kasify.model.StoredDocument
import eu.kasify.model.api.BookingInvoicesResponse
import eu.kasify.model.api.CheckinInvoiceRequest
import eu.kasify.model.api.GuestRecipient
import eu.kasify.model.api.InvoiceBlocker
import eu.kasify.model.api.InvoiceProposal
import eu.kasify.model.api.InvoiceRecipient
import eu.kasify.model.api.InvoiceSummary
import eu.kasify.model.api.InvoicesPage
import eu.kasify.model.api.requests.IssueInvoiceRequest
import eu.kasify.model.api.requests.RectifyInvoiceRequest
import eu.kasify.routes.Errors
import eu.kasify.routes.exceptions.BadParamRequestException
import eu.kasify.routes.exceptions.ConflictException
import eu.kasify.routes.exceptions.InternalServerException
import eu.kasify.routes.exceptions.NotFoundException
import eu.kasify.services.BookingChargesService
import eu.kasify.services.storage.DocumentStorage
import io.github.oshai.kotlinlogging.KotlinLogging
import java.security.MessageDigest
import java.time.Clock
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import kotlin.uuid.Uuid
import eu.kasify.model.api.Invoice as ApiInvoice
import eu.kasify.model.api.InvoiceEmail as ApiInvoiceEmail
import eu.kasify.model.api.InvoiceLine as ApiInvoiceLine

private val logger = KotlinLogging.logger {}

/** A draft ready to be numbered, with what goes with it in the same transaction. */
private data class PreparedInvoice(
    val draft: InvoiceDraft,
    val accountId: Uuid,
    // The original invoice, when this is a rectifying one.
    val rectified: Invoice? = null,
    // Corrected charges to save with a rectifying invoice that changes the amounts.
    val replaceCharges: BookingCharges? = null,
    // The booking's latest invoice this one was prepared from (null: the original). Issuing checks
    // it's still the latest.
    val basedOn: Uuid? = null,
)

/**
 * Invoices of bookings (specs/invoicing.md): proposal, preview, issue, rectify and download.
 * Owner-only: the routes check the caller is a member of the property's account.
 */
class InvoiceService(
    private val invoicesRepository: InvoicesRepository,
    private val chargesRepository: BookingChargesRepository,
    private val chargesService: BookingChargesService,
    private val issuerService: IssuerService,
    private val issuersRepository: IssuersRepository,
    private val geoRepository: GeoRepository,
    private val guestsRepository: GuestsRepository,
    private val invoiceRequestsRepository: InvoiceRequestsRepository,
    private val storage: DocumentStorage,
    private val renderer: InvoicePdfRenderer = InvoicePdfRenderer(),
    private val clock: Clock = Clock.systemUTC(),
) {
    /** What would be issued now, nothing saved (INV-003). */
    suspend fun proposal(
        booking: Booking,
        property: Property,
    ): InvoiceProposal {
        val charges = chargesRepository.get(booking.id)
        val invoices = invoicesRepository.listForBooking(booking.id)
        val issuer = issuerService.resolveForProperty(property)
        val lines = charges?.let { InvoiceBuilder.linesFromCharges(it.lines) }.orEmpty()
        val total = charges?.totalCents ?: 0
        val blocking =
            buildList {
                if (booking.channel == BookingChannel.Owner) add(InvoiceBlocker.OwnerStay)
                if (invoices.any { it.kind == InvoiceKind.Invoice }) add(InvoiceBlocker.AlreadyIssued)
                if (charges == null) add(InvoiceBlocker.NoCharges)
                if (charges != null && total == 0L) add(InvoiceBlocker.ZeroTotal)
                if (issuer == null) add(InvoiceBlocker.NoIssuer)
            }
        val guests = guestRecipients(booking)
        val savedRequest = invoiceRequestsRepository.get(booking.id)
        // "For me" by a guest who was deleted since: as if nobody had answered.
        val checkinRequest =
            savedRequest?.takeUnless { request ->
                request.choice == InvoiceRequestChoice.Guest && guests.none { it.guestId == request.guestId }
            }
        // What the guest asked for at check-in comes first (INV-010): a complete invoice to them or
        // to whom they typed. Otherwise the first registered guest, else the principal guest.
        val requested =
            when (checkinRequest?.choice) {
                InvoiceRequestChoice.Guest ->
                    guests.find { it.guestId == checkinRequest.guestId }?.recipient
                InvoiceRequestChoice.Other -> checkinRequest.recipient
                null -> null
            }
        val recipient =
            requested ?: guests.firstOrNull()?.recipient ?: InvoiceBuilder.proposeRecipient(booking, null, emptyMap(), null)
        val wantsComplete = requested != null || total > InvoiceBuilder.SIMPLIFIED_LIMIT_CENTS
        val type = InvoiceBuilder.chooseType(null, total, if (wantsComplete) recipient else null)
        return InvoiceProposal(
            canIssue = blocking.isEmpty(),
            blocking = blocking,
            warnings = InvoiceBuilder.warnings(type, total, recipient, lines, null, booking, property),
            issuer = issuer?.let { issuerService.get(property.accountId, it.id) },
            type = type,
            completeRequired = total > InvoiceBuilder.SIMPLIFIED_LIMIT_CENTS,
            recipient = recipient,
            guests = guests,
            issueDate = today(property),
            operationDate = charges?.taxPointDate,
            currency = charges?.currency ?: property.currency,
            baseCents = charges?.baseCents ?: 0,
            taxCents = charges?.taxCents ?: 0,
            totalCents = total,
            taxSummary = ApiInvoiceLine.summarize(lines),
            lines = lines.map { ApiInvoiceLine.from(it) },
            invoices = invoices.map { InvoiceSummary.from(it) },
            checkinRequest = checkinRequest?.let { CheckinInvoiceRequest.from(it) },
            suggestedEmail = suggestedEmail(booking, savedRequest),
        )
    }

    /**
     * Where to email the booking's invoices (INV-011): the address given at check-in, else the
     * first registered guest's, else the booking's principal guest's.
     */
    suspend fun suggestedEmail(booking: Booking): String? = suggestedEmail(booking, invoiceRequestsRepository.get(booking.id))

    private suspend fun suggestedEmail(
        booking: Booking,
        checkinRequest: InvoiceRequest?,
    ): String? =
        checkinRequest?.email?.takeIf { it.isNotBlank() }
            ?: guestsRepository.getAllGuestsByBooking(booking.id).firstNotNullOfOrNull { it.email?.takeIf(String::isNotBlank) }
            ?: booking.guestEmail?.takeIf { it.isNotBlank() }

    /** The PDF [issue] would produce, watermarked DRAFT and without number. */
    suspend fun preview(
        booking: Booking,
        property: Property,
        request: IssueInvoiceRequest,
        userId: Uuid,
    ): ByteArray = renderPreview(prepareOriginal(booking, property, request, userId, draft = true))

    /** Issues the booking's original invoice (INV-003..006). */
    suspend fun issue(
        booking: Booking,
        property: Property,
        request: IssueInvoiceRequest,
        userId: Uuid,
    ): ApiInvoice = toApi(store(prepareOriginal(booking, property, request, userId)))

    suspend fun rectificationPreview(
        original: Invoice,
        booking: Booking,
        property: Property,
        request: RectifyInvoiceRequest,
        userId: Uuid,
    ): ByteArray = renderPreview(prepareRectification(original, booking, property, request, userId, draft = true))

    /** Issues a rectifying invoice of [original] (INV-007). */
    suspend fun rectify(
        original: Invoice,
        booking: Booking,
        property: Property,
        request: RectifyInvoiceRequest,
        userId: Uuid,
    ): ApiInvoice = toApi(store(prepareRectification(original, booking, property, request, userId)))

    /** Invoice [id] when its issuer belongs to [accountId]; otherwise 404, as if it didn't exist. */
    suspend fun getForAccount(
        id: Uuid,
        accountId: Uuid,
    ): Invoice {
        val invoice = invoicesRepository.get(id)
        if (invoice == null || issuersRepository.get(invoice.issuerId)?.issuer?.accountId != accountId) {
            throw NotFoundException(Errors.ERROR_INVOICES_NOT_FOUND, code = Errors.CODE_INVOICES_NOT_FOUND)
        }
        return invoice
    }

    suspend fun toApi(invoice: Invoice): ApiInvoice = toApi(invoicesRepository.listForBooking(invoice.bookingId), invoice, emailsOf(listOf(invoice.id)))

    suspend fun listForBooking(booking: Booking): BookingInvoicesResponse {
        val chain = invoicesRepository.listForBooking(booking.id)
        val emails = emailsOf(chain.map { it.id })
        return BookingInvoicesResponse(chain.map { toApi(chain, it, emails) }, suggestedEmail(booking))
    }

    private suspend fun emailsOf(invoiceIds: List<Uuid>): Map<Uuid, List<ApiInvoiceEmail>> =
        invoiceRequestsRepository
            .listEmails(invoiceIds)
            .groupBy({ it.invoiceId }, { ApiInvoiceEmail.from(it) })

    suspend fun list(
        filter: InvoiceFilter,
        page: Int,
        size: Int,
    ): InvoicesPage {
        val (invoices, total) = invoicesRepository.list(filter, page, size)
        return InvoicesPage(invoices.map { InvoiceSummary.from(it) }, page, size, total)
    }

    /** The stored PDF of [invoice], checked against its SHA-256 (INV-008). Never re-rendered. */
    suspend fun pdf(invoice: Invoice): ByteArray {
        val bytes =
            try {
                storage.get(invoice.pdfKey)
            } catch (e: Exception) {
                logger.error(e) { "Failed to read the PDF of invoice ${invoice.id} (${invoice.pdfKey})" }
                null
            }
        if (bytes == null || sha256(bytes) != invoice.pdfSha256) {
            logger.error { "The stored PDF of invoice ${invoice.id} is missing or doesn't match its checksum" }
            throw InternalServerException(Errors.ERROR_INVOICES_DOCUMENT_UNAVAILABLE, code = Errors.CODE_INVOICES_DOCUMENT_UNAVAILABLE)
        }
        return bytes
    }

    private fun toApi(
        chain: List<Invoice>,
        invoice: Invoice,
        emails: Map<Uuid, List<ApiInvoiceEmail>>,
    ): ApiInvoice =
        ApiInvoice.from(
            invoice,
            emails = emails[invoice.id].orEmpty(),
            rectifies = invoice.rectifiesInvoiceId?.let { id -> chain.find { it.id == id } }?.let { ApiInvoice.refOf(it) },
            rectifiedBy =
                if (invoice.kind == InvoiceKind.Invoice) {
                    chain.filter { it.rectifiesInvoiceId == invoice.id }.map { ApiInvoice.refOf(it) }
                } else {
                    emptyList()
                },
        )

    private suspend fun prepareOriginal(
        booking: Booking,
        property: Property,
        request: IssueInvoiceRequest,
        userId: Uuid,
        draft: Boolean = false,
    ): PreparedInvoice {
        if (booking.channel == BookingChannel.Owner) {
            throw ConflictException(Errors.ERROR_INVOICES_OWNER_STAY, code = Errors.CODE_INVOICES_OWNER_STAY)
        }
        if (invoicesRepository.listForBooking(booking.id).any { it.kind == InvoiceKind.Invoice }) {
            throw ConflictException(Errors.ERROR_INVOICES_ALREADY_ISSUED, code = Errors.CODE_INVOICES_ALREADY_ISSUED)
        }
        // Charges edited on the invoice screen replace the saved ones when issuing (same transaction).
        val edited = request.charges?.let { chargesService.preview(booking, property, it, userId).charges }
        val charges =
            edited
                ?: chargesRepository.get(booking.id)
                ?: throw ConflictException(Errors.ERROR_INVOICES_NO_CHARGES, code = Errors.CODE_INVOICES_NO_CHARGES)
        val issuer =
            issuerService.resolveForProperty(property)
                ?: throw ConflictException(Errors.ERROR_INVOICES_NO_ISSUER, code = Errors.CODE_INVOICES_NO_ISSUER)
        if (charges.totalCents == 0L) {
            throw BadParamRequestException(Errors.ERROR_INVOICES_ZERO_TOTAL, code = Errors.CODE_INVOICES_ZERO_TOTAL)
        }
        validateTexts(request.notes, request.exemptionNote, null)
        val lines = InvoiceBuilder.linesFromCharges(charges.lines)
        val recipient = InvoiceBuilder.normalize(request.recipient)
        val type = InvoiceBuilder.chooseType(request.type, charges.totalCents, recipient)
        val exemptionNote = request.exemptionNote?.trim()?.ifEmpty { null }
        enforce(InvoiceBuilder.violation(type, charges.totalCents, recipient, lines, exemptionNote), draft)
        return PreparedInvoice(
            draft =
                draft(
                    issuer = issuer,
                    booking = booking,
                    property = property,
                    kind = InvoiceKind.Invoice,
                    type = type,
                    recipient = recipient,
                    lines = lines,
                    operationDate = charges.taxPointDate,
                    userId = userId,
                    notes = request.notes,
                    exemptionNote = exemptionNote,
                ),
            accountId = property.accountId,
            replaceCharges = edited,
        )
    }

    private suspend fun prepareRectification(
        original: Invoice,
        booking: Booking,
        property: Property,
        request: RectifyInvoiceRequest,
        userId: Uuid,
        draft: Boolean = false,
    ): PreparedInvoice {
        if (original.kind != InvoiceKind.Invoice) {
            throw ConflictException(Errors.ERROR_INVOICES_NOT_ORIGINAL, code = Errors.CODE_INVOICES_NOT_ORIGINAL)
        }
        val chain = invoicesRepository.listForBooking(original.bookingId)
        if (chain.any { it.rectificationReason == RectificationReason.BookingCancelled }) {
            throw ConflictException(Errors.ERROR_INVOICES_ALREADY_CANCELLED, code = Errors.CODE_INVOICES_ALREADY_CANCELLED)
        }
        validateTexts(request.notes, request.exemptionNote, request.note)
        val (currentLines, currentRecipient) = InvoiceBuilder.currentPosition(chain)

        fun invalid(message: String): Nothing = throw BadParamRequestException(message, code = Errors.CODE_INVOICES_INVALID)

        val reason = request.reason
        if (reason == RectificationReason.AmountsChanged && request.charges == null) invalid(Errors.ERROR_INVOICES_CHARGES_REQUIRED)
        if (reason == RectificationReason.RecipientChanged && request.recipient == null) invalid(Errors.ERROR_INVOICES_RECIPIENT_MISSING)
        if (reason == RectificationReason.Other && request.note.isNullOrBlank()) invalid(Errors.ERROR_INVOICES_NOTE_REQUIRED)
        if (reason == RectificationReason.BookingCancelled && (request.charges != null || request.recipient != null)) {
            invalid(Errors.ERROR_INVOICES_CANCEL_TAKES_NOTHING)
        }
        // amounts_changed may carry the recipient: a simplified invoice corrected over 400 € becomes
        // complete and needs one.
        if (reason == RectificationReason.RecipientChanged && request.charges != null) invalid(Errors.ERROR_INVOICES_RECIPIENT_TAKES_NO_CHARGES)

        val corrected =
            request.charges
                ?.takeIf { reason == RectificationReason.AmountsChanged || reason == RectificationReason.Other }
                ?.let { chargesService.computeForRectification(booking, property, it, userId).charges }
        val replacement =
            when {
                reason == RectificationReason.BookingCancelled -> emptyList()
                corrected != null -> corrected.lines
                else -> InvoiceBuilder.asChargeLines(currentLines)
            }
        val recipient =
            if (request.recipient != null) InvoiceBuilder.normalize(request.recipient) else currentRecipient
        if (reason != RectificationReason.BookingCancelled &&
            InvoiceBuilder.sameLines(currentLines, replacement) &&
            recipient == currentRecipient
        ) {
            throw BadParamRequestException(Errors.ERROR_INVOICES_NOTHING_TO_RECTIFY, code = Errors.CODE_INVOICES_NOTHING_TO_RECTIFY)
        }
        val lines = InvoiceBuilder.rectificationLines(currentLines, replacement)
        val correctedTotal = replacement.sumOf { it.amountCents }
        val type = InvoiceBuilder.rectifyingType(original, correctedTotal)
        val exemptionNote = request.exemptionNote?.trim()?.ifEmpty { null } ?: original.exemptionNote
        // The rules apply to what the booking is invoiced for after the correction.
        enforce(InvoiceBuilder.violation(type, correctedTotal, recipient, lines, exemptionNote), draft)

        val issuer =
            issuersRepository.get(original.issuerId)?.issuer
                ?: throw NotFoundException(Errors.ERROR_ISSUERS_NOT_FOUND, code = Errors.CODE_ISSUERS_NOT_FOUND)
        return PreparedInvoice(
            draft =
                draft(
                    issuer = issuer,
                    booking = booking,
                    property = property,
                    kind = InvoiceKind.Rectifying,
                    type = type,
                    recipient = recipient,
                    lines = lines,
                    operationDate = corrected?.taxPointDate ?: original.operationDate,
                    userId = userId,
                    notes = request.notes,
                    exemptionNote = exemptionNote,
                    rectified = original,
                    reason = reason,
                    reasonNote = request.note,
                ),
            accountId = property.accountId,
            rectified = original,
            replaceCharges = corrected,
            basedOn = chain.last().id,
        )
    }

    private suspend fun draft(
        issuer: Issuer,
        booking: Booking,
        property: Property,
        kind: InvoiceKind,
        type: InvoiceType,
        recipient: InvoiceRecipient?,
        lines: List<eu.kasify.model.InvoiceLine>,
        operationDate: LocalDate,
        userId: Uuid,
        notes: String?,
        exemptionNote: String?,
        rectified: Invoice? = null,
        reason: RectificationReason? = null,
        reasonNote: String? = null,
    ): InvoiceDraft {
        val country =
            checkNotNull(geoRepository.getCountryById(issuer.countryId)) { "Country ${issuer.countryId} of issuer ${issuer.id} not found" }
        return InvoiceDraft(
            issuerId = issuer.id,
            bookingId = booking.id,
            propertyId = property.id,
            kind = kind,
            type = type,
            rectifiesInvoiceId = rectified?.id,
            rectificationReason = reason,
            rectificationNote = reasonNote?.trim()?.ifEmpty { null },
            issueDate = today(property),
            operationDate = operationDate,
            issuedAt = OffsetDateTime.now(clock).withOffsetSameInstant(ZoneOffset.UTC),
            issuedBy = userId,
            currency = property.currency,
            issuer = InvoiceBuilder.issuerSnapshot(issuer, country),
            recipient = recipient,
            booking = InvoiceBuilder.bookingSnapshot(booking, property),
            notes = notes?.trim()?.ifEmpty { null },
            exemptionNote = exemptionNote,
            lines = lines,
        )
    }

    /**
     * Numbers, renders, inserts and stores in one transaction (INV-005). Another request that
     * issued for the booking meanwhile: 409 (already issued, or the invoices changed).
     */
    private suspend fun store(prepared: PreparedInvoice): Invoice =
        try {
            invoicesRepository.issue(
                draft = prepared.draft,
                basedOn = prepared.basedOn,
                replaceCharges = prepared.replaceCharges,
                renderPdf = { invoice ->
                    val bytes = renderer.render(invoice, draft = false, rectified = prepared.rectified)
                    val key =
                        "accounts/${prepared.accountId}/invoices/${invoice.issuerId}/${invoice.issueDate.year}/" +
                            "${invoice.fullNumber}-${invoice.id}.pdf"
                    RenderedDocument(key = key, bytes = bytes, sha256 = sha256(bytes))
                },
                uploadPdf = { pdf -> storage.put(pdf.key, pdf.bytes, "application/pdf") },
            )
        } catch (_: StaleInvoiceChainException) {
            if (prepared.basedOn == null) {
                throw ConflictException(Errors.ERROR_INVOICES_ALREADY_ISSUED, code = Errors.CODE_INVOICES_ALREADY_ISSUED)
            }
            throw ConflictException(Errors.ERROR_INVOICES_CHANGED, code = Errors.CODE_INVOICES_CHANGED)
        }

    private fun renderPreview(prepared: PreparedInvoice): ByteArray {
        val invoice =
            prepared.draft.toInvoice(
                id = Uuid.random(),
                seriesId = Uuid.random(),
                number = 0,
                fullNumber = "—",
                previousInvoiceId = null,
                pdf = StoredDocument("", "", 0),
            )
        return renderer.render(invoice, draft = true, rectified = prepared.rectified)
    }

    /** The booking's registered guests as invoice recipients (INV-003). */
    private suspend fun guestRecipients(booking: Booking): List<GuestRecipient> {
        val guests = guestsRepository.getAllGuestsByBooking(booking.id)
        val countries =
            geoRepository.getCountriesByIds(guests.flatMap { listOfNotNull(it.residenceCountryId, it.nationalityCountryId) }.toSet())
        return guests.mapNotNull { guest ->
            val cityName = guest.residenceCityId?.let { geoRepository.getCityById(it)?.name }
            InvoiceBuilder.proposeRecipient(booking, guest, countries, cityName)?.let { GuestRecipient(guest.id, it) }
        }
    }

    private fun today(property: Property): LocalDate = LocalDate.now(clock.withZone(ZoneId.of(property.tzone)))

    /**
     * Throws for [violation]. A [draft] (the preview) is still drawn while the customer's data is
     * incomplete, so the owner sees the invoice as they fill it in; issuing requires it.
     */
    private fun enforce(
        violation: InvoiceRuleViolation?,
        draft: Boolean,
    ) {
        val aboutRecipient =
            violation == InvoiceRuleViolation.RecipientRequired || violation == InvoiceRuleViolation.CompanyTaxIdRequired
        if (draft && aboutRecipient) return
        when (violation) {
            null -> Unit
            InvoiceRuleViolation.SimplifiedOverLimit ->
                throw BadParamRequestException(Errors.ERROR_INVOICES_SIMPLIFIED_OVER_LIMIT, code = Errors.CODE_INVOICES_SIMPLIFIED_OVER_LIMIT)
            InvoiceRuleViolation.RecipientRequired ->
                throw BadParamRequestException(Errors.ERROR_INVOICES_RECIPIENT_REQUIRED, code = Errors.CODE_INVOICES_RECIPIENT_REQUIRED)
            InvoiceRuleViolation.CompanyTaxIdRequired ->
                throw BadParamRequestException(
                    Errors.ERROR_INVOICES_COMPANY_TAX_ID_REQUIRED,
                    code = Errors.CODE_INVOICES_COMPANY_TAX_ID_REQUIRED,
                )
            InvoiceRuleViolation.ExemptionNoteRequired ->
                throw BadParamRequestException(
                    Errors.ERROR_INVOICES_EXEMPTION_NOTE_REQUIRED,
                    code = Errors.CODE_INVOICES_EXEMPTION_NOTE_REQUIRED,
                )
        }
    }

    private fun validateTexts(
        notes: String?,
        exemptionNote: String?,
        reasonNote: String?,
    ) {
        fun invalid(message: String): Nothing = throw BadParamRequestException(message, code = Errors.CODE_INVOICES_INVALID)
        if ((notes?.trim()?.length ?: 0) > MAX_NOTES) invalid(Errors.ERROR_FIELD_TOO_LONG.format("notes", MAX_NOTES))
        if ((exemptionNote?.trim()?.length ?: 0) > MAX_EXEMPTION_NOTE) invalid(Errors.ERROR_FIELD_TOO_LONG.format("exemption_note", MAX_EXEMPTION_NOTE))
        if ((reasonNote?.trim()?.length ?: 0) > MAX_NOTES) invalid(Errors.ERROR_FIELD_TOO_LONG.format("note", MAX_NOTES))
    }

    private companion object {
        const val MAX_NOTES = 500
        const val MAX_EXEMPTION_NOTE = 200

        fun sha256(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
    }
}
