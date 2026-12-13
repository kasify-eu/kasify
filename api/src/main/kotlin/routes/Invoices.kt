package eu.kasify.routes

import eu.kasify.authenticatedAndRateLimited
import eu.kasify.db.BookingsRepository
import eu.kasify.db.InvoiceFilter
import eu.kasify.db.PropertiesRepository
import eu.kasify.db.model.InvoiceKind
import eu.kasify.model.api.BookingInvoicesResponse
import eu.kasify.model.api.Invoice
import eu.kasify.model.api.InvoiceEmail
import eu.kasify.model.api.InvoiceProposal
import eu.kasify.model.api.InvoicesPage
import eu.kasify.model.api.requests.IssueInvoiceRequest
import eu.kasify.model.api.requests.RectifyInvoiceRequest
import eu.kasify.model.api.requests.SendInvoiceEmailRequest
import eu.kasify.routes.exceptions.BadParamRequestException
import eu.kasify.routes.exceptions.NotFoundException
import eu.kasify.routes.extensions.getPageableWithLimit
import eu.kasify.routes.extensions.getPathBooking
import eu.kasify.routes.extensions.getProperty
import eu.kasify.security.getKasifyUser
import eu.kasify.services.AuthorizationService
import eu.kasify.services.invoicing.InvoiceBookService
import eu.kasify.services.invoicing.InvoiceEmailService
import eu.kasify.services.invoicing.InvoiceService
import eu.kasify.versionedRouting
import io.ktor.http.ContentDisposition
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.openapi.jsonSchema
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCall
import io.ktor.server.request.receive
import io.ktor.server.response.header
import io.ktor.server.response.respond
import io.ktor.server.response.respondBytes
import io.ktor.server.routing.get
import io.ktor.server.routing.openapi.describe
import io.ktor.server.routing.post
import io.ktor.utils.io.ExperimentalKtorApi
import org.koin.ktor.ext.inject
import java.time.LocalDate
import kotlin.uuid.Uuid

private const val ISSUE_BAD_REQUEST =
    "Codes: invoices.zero_total, invoices.simplified_over_limit (over 400 €), invoices.recipient_required " +
        "(complete invoice without name or address), invoices.company_tax_id_required, " +
        "invoices.exemption_note_required, invoices.invalid (text lengths)"

private const val ISSUE_CONFLICT =
    "Owner stay (invoices.owner_stay), no charges (invoices.no_charges), no issuer for the property " +
        "(invoices.no_issuer) or the booking already has an invoice (invoices.already_issued)"

private const val RECTIFY_BAD_REQUEST =
    "Codes: invoices.invalid (missing charges, recipient or note for the reason), invoices.nothing_to_rectify, " +
        "invoices.simplified_over_limit, invoices.recipient_required, invoices.company_tax_id_required, " +
        "invoices.exemption_note_required, and the booking_charges.* codes of the corrected charges"

private const val RECTIFY_CONFLICT =
    "Not the original invoice (invoices.not_original) or already cancelled (invoices.already_cancelled)"

private suspend fun ApplicationCall.respondPdf(
    bytes: ByteArray,
    fileName: String,
    inline: Boolean = false,
) {
    response.header(
        HttpHeaders.ContentDisposition,
        (if (inline) ContentDisposition.Inline else ContentDisposition.Attachment)
            .withParameter(ContentDisposition.Parameters.FileName, fileName)
            .toString(),
    )
    response.header(HttpHeaders.CacheControl, "private, no-store")
    respondBytes(bytes, ContentType.Application.Pdf)
}

/** Invoices of bookings (specs/invoicing.md). Owner-only. */
@OptIn(ExperimentalKtorApi::class)
fun Application.configureInvoicesRouting() {
    val bookingsRepository by inject<BookingsRepository>()
    val propertiesRepository by inject<PropertiesRepository>()
    val authorizationService by inject<AuthorizationService>()
    val invoiceService by inject<InvoiceService>()
    val invoiceBookService by inject<InvoiceBookService>()
    val invoiceEmailService by inject<InvoiceEmailService>()

    versionedRouting {
        authenticatedAndRateLimited {
            get("/bookings/{id}/invoices/proposal") {
                val user = call.getKasifyUser()
                val booking = call.getPathBooking(bookingsRepository)
                val property = call.getProperty(propertiesRepository, booking.propertyId)
                authorizationService.requireOwner(user, property)
                call.respond(invoiceService.proposal(booking, property))
            }.describe {
                tag("Invoicing")
                summary = "Invoice proposal"
                description =
                    "What would be issued now, nothing saved: issuer, proposed type and recipient (the principal guest), " +
                    "lines, totals, `blocking` reasons and `warnings`."
                parameters { path("id") { description = "Booking id" } }
                responses {
                    HttpStatusCode.OK {
                        description = "The proposal"
                        schema = jsonSchema<InvoiceProposal>()
                    }
                    HttpStatusCode.Forbidden { description = "Caller is not the property owner" }
                    HttpStatusCode.NotFound { description = "Booking not found" }
                }
            }

            post("/bookings/{id}/invoices/preview") {
                val user = call.getKasifyUser()
                val booking = call.getPathBooking(bookingsRepository)
                val property = call.getProperty(propertiesRepository, booking.propertyId)
                authorizationService.requireOwner(user, property)
                val request = call.receive<IssueInvoiceRequest>()
                call.respondPdf(invoiceService.preview(booking, property, request, user.userId), "preview.pdf", inline = true)
            }.describe {
                tag("Invoicing")
                summary = "Preview an invoice"
                description = "Same body and rules as issuing. Returns the PDF watermarked DRAFT, without number; saves nothing."
                parameters { path("id") { description = "Booking id" } }
                requestBody {
                    required = true
                    schema = jsonSchema<IssueInvoiceRequest>()
                }
                responses {
                    HttpStatusCode.OK { description = "application/pdf" }
                    HttpStatusCode.BadRequest { description = ISSUE_BAD_REQUEST }
                    HttpStatusCode.Forbidden { description = "Caller is not the property owner" }
                    HttpStatusCode.NotFound { description = "Booking not found" }
                    HttpStatusCode.Conflict { description = ISSUE_CONFLICT }
                }
            }

            post("/bookings/{id}/invoices") {
                val user = call.getKasifyUser()
                val booking = call.getPathBooking(bookingsRepository)
                val property = call.getProperty(propertiesRepository, booking.propertyId)
                authorizationService.requireOwner(user, property)
                val request = call.receive<IssueInvoiceRequest>()
                call.respond(HttpStatusCode.Created, invoiceService.issue(booking, property, request, user.userId))
            }.describe {
                tag("Invoicing")
                summary = "Issue the invoice of a booking"
                description =
                    "Issues the booking's invoice from its charges: assigns the next number of the issuer's series, " +
                    "stores the PDF and locks the charges. An issued invoice never changes: correct it with a rectifying invoice."
                parameters { path("id") { description = "Booking id" } }
                requestBody {
                    required = true
                    schema = jsonSchema<IssueInvoiceRequest>()
                }
                responses {
                    HttpStatusCode.Created {
                        description = "The issued invoice"
                        schema = jsonSchema<Invoice>()
                    }
                    HttpStatusCode.BadRequest { description = ISSUE_BAD_REQUEST }
                    HttpStatusCode.Forbidden { description = "Caller is not the property owner" }
                    HttpStatusCode.NotFound { description = "Booking not found" }
                    HttpStatusCode.Conflict { description = ISSUE_CONFLICT }
                }
            }

            get("/bookings/{id}/invoices") {
                val user = call.getKasifyUser()
                val booking = call.getPathBooking(bookingsRepository)
                val property = call.getProperty(propertiesRepository, booking.propertyId)
                authorizationService.requireOwner(user, property)
                call.respond(invoiceService.listForBooking(booking))
            }.describe {
                tag("Invoicing")
                summary = "Invoices of a booking"
                description = "The original invoice and its rectifying invoices, oldest first."
                parameters { path("id") { description = "Booking id" } }
                responses {
                    HttpStatusCode.OK {
                        description = "The invoices"
                        schema = jsonSchema<BookingInvoicesResponse>()
                    }
                    HttpStatusCode.Forbidden { description = "Caller is not the property owner" }
                    HttpStatusCode.NotFound { description = "Booking not found" }
                }
            }

            get("/invoices") {
                val user = call.getKasifyUser()
                val params = call.request.queryParameters

                fun uuid(name: String): Uuid? = params[name]?.let { runCatching { Uuid.parse(it) }.getOrNull() ?: throw BadParamRequestException(Errors.ERROR_FIELD_INCORRECT_FORMAT.format(name)) }

                fun date(name: String): LocalDate? = params[name]?.let { runCatching { LocalDate.parse(it) }.getOrNull() ?: throw BadParamRequestException("$name must be an ISO date") }
                val kind =
                    params["kind"]?.let { value ->
                        InvoiceKind.entries.find { it.dbValue == value } ?: throw BadParamRequestException(Errors.ERROR_INVOICES_INVALID_KIND)
                    }
                val pageable = call.getPageableWithLimit()
                val filter =
                    InvoiceFilter(
                        accountId = user.accountId,
                        issuerId = uuid("issuer_id"),
                        propertyId = uuid("property_id"),
                        from = date("from"),
                        to = date("to"),
                        kind = kind,
                        query = params["q"],
                    )
                call.respond(invoiceService.list(filter, pageable.page, pageable.size))
            }.describe {
                tag("Invoicing")
                summary = "List invoices"
                description = "The invoices of the caller's account, newest first, paginated."
                parameters {
                    query("issuer_id") { description = "Only this issuer" }
                    query("property_id") { description = "Only this property" }
                    query("from") { description = "Issued on or after this date (YYYY-MM-DD)" }
                    query("to") { description = "Issued on or before this date (YYYY-MM-DD)" }
                    query("kind") { description = "invoice or rectifying" }
                    query("q") { description = "Matches the number or the recipient's name" }
                    query("page") { description = "Page, from 0" }
                    query("size") { description = "Page size, at most 100" }
                }
                responses {
                    HttpStatusCode.OK {
                        description = "One page of invoices and the total count"
                        schema = jsonSchema<InvoicesPage>()
                    }
                    HttpStatusCode.BadRequest { description = "A malformed filter" }
                }
            }

            get("/invoices/book") {
                val user = call.getKasifyUser()
                val params = call.request.queryParameters

                fun required(name: String): String = params[name]?.takeIf { it.isNotBlank() } ?: throw BadParamRequestException(Errors.ERROR_INVOICES_BOOK_PARAMS)
                val issuerId =
                    runCatching { Uuid.parse(required("issuer_id")) }.getOrNull()
                        ?: throw BadParamRequestException(Errors.ERROR_FIELD_INCORRECT_FORMAT.format("issuer_id"))

                fun date(name: String): LocalDate = runCatching { LocalDate.parse(required(name)) }.getOrNull() ?: throw BadParamRequestException("$name must be an ISO date")
                val export = invoiceBookService.export(user.accountId, issuerId, date("from"), date("to"))
                call.response.header(
                    HttpHeaders.ContentDisposition,
                    ContentDisposition.Attachment
                        .withParameter(ContentDisposition.Parameters.FileName, export.fileName)
                        .toString(),
                )
                call.response.header(HttpHeaders.CacheControl, "private, no-store")
                call.respondBytes(export.bytes, ContentType.Application.Zip)
            }.describe {
                tag("Invoicing")
                summary = "Export the invoice book"
                description =
                    "The book of invoices issued (libro registro de facturas expedidas) of one issuer over a period, as a ZIP: " +
                    "the book as PDF and as CSV for Excel (one row per invoice and VAT rate, with the totals per rate), and the " +
                    "stored PDF of every invoice issued in the period, rectifying ones included."
                parameters {
                    query("issuer_id") {
                        description = "The issuer whose book it is"
                        required = true
                    }
                    query("from") {
                        description = "Issued on or after this date (YYYY-MM-DD)"
                        required = true
                    }
                    query("to") {
                        description = "Issued on or before this date (YYYY-MM-DD). A year at most after from"
                        required = true
                    }
                }
                responses {
                    HttpStatusCode.OK { description = "application/zip" }
                    HttpStatusCode.BadRequest {
                        description = "Missing or malformed parameters, or a period backwards or longer than a year (invoices.book_invalid_period)"
                    }
                    HttpStatusCode.NotFound { description = "Not found or another account's issuer (issuers.not_found)" }
                    HttpStatusCode.InternalServerError { description = "A stored invoice PDF can't be read (invoices.document_unavailable)" }
                }
            }

            get("/invoices/{id}") {
                val user = call.getKasifyUser()
                val invoice = invoiceService.getForAccount(call.pathUuid("id", "Invoice id"), user.accountId)
                call.respond(invoiceService.toApi(invoice))
            }.describe {
                tag("Invoicing")
                summary = "Get an invoice"
                parameters { path("id") { description = "Invoice id" } }
                responses {
                    HttpStatusCode.OK {
                        description = "The invoice"
                        schema = jsonSchema<Invoice>()
                    }
                    HttpStatusCode.NotFound { description = "Not found or another account's (code: invoices.not_found)" }
                }
            }

            get("/invoices/{id}/pdf") {
                val user = call.getKasifyUser()
                val invoice = invoiceService.getForAccount(call.pathUuid("id", "Invoice id"), user.accountId)
                call.respondPdf(invoiceService.pdf(invoice), "${invoice.fullNumber}.pdf")
            }.describe {
                tag("Invoicing")
                summary = "Download an invoice PDF"
                description = "The PDF stored when the invoice was issued, byte for byte. Never regenerated."
                parameters { path("id") { description = "Invoice id" } }
                responses {
                    HttpStatusCode.OK { description = "application/pdf" }
                    HttpStatusCode.NotFound { description = "Not found or another account's (code: invoices.not_found)" }
                    HttpStatusCode.InternalServerError { description = "The stored PDF can't be read (invoices.document_unavailable)" }
                }
            }

            post("/invoices/{id}/emails") {
                val user = call.getKasifyUser()
                val invoice = invoiceService.getForAccount(call.pathUuid("id", "Invoice id"), user.accountId)
                val booking = bookingsRepository.getBooking(invoice.bookingId) ?: throw notFound()
                val property = call.getProperty(propertiesRepository, booking.propertyId)
                authorizationService.requireOwner(user, property)
                val request = call.receive<SendInvoiceEmailRequest>()
                call.respond(HttpStatusCode.Created, invoiceEmailService.send(invoice, request, user.userId))
            }.describe {
                tag("Invoicing")
                summary = "Email an invoice"
                description =
                    "Emails the invoice to `email` with its stored PDF attached, in `locale` (es, en; default es). " +
                    "Replies go to the issuer's email. Sent in the background: the invoice's `emails` show the status " +
                    "(sending, sent, failed). Any invoice can be sent, as many times as needed."
                parameters { path("id") { description = "Invoice id" } }
                requestBody {
                    required = true
                    schema = jsonSchema<SendInvoiceEmailRequest>()
                }
                responses {
                    HttpStatusCode.Created {
                        description = "The email, queued"
                        schema = jsonSchema<InvoiceEmail>()
                    }
                    HttpStatusCode.BadRequest { description = "Not a valid email address (invoices.invalid_email)" }
                    HttpStatusCode.NotFound { description = "Not found or another account's (code: invoices.not_found)" }
                }
            }

            post("/invoices/{id}/rectifications/preview") {
                val user = call.getKasifyUser()
                val invoice = invoiceService.getForAccount(call.pathUuid("id", "Invoice id"), user.accountId)
                val booking = bookingsRepository.getBooking(invoice.bookingId) ?: throw notFound()
                val property = call.getProperty(propertiesRepository, booking.propertyId)
                authorizationService.requireOwner(user, property)
                val request = call.receive<RectifyInvoiceRequest>()
                val pdf = invoiceService.rectificationPreview(invoice, booking, property, request, user.userId)
                call.respondPdf(pdf, "preview.pdf", inline = true)
            }.describe {
                tag("Invoicing")
                summary = "Preview a rectifying invoice"
                description = "Same body and rules as rectifying. Returns the PDF watermarked DRAFT; saves nothing."
                parameters { path("id") { description = "Id of the original invoice" } }
                requestBody {
                    required = true
                    schema = jsonSchema<RectifyInvoiceRequest>()
                }
                responses {
                    HttpStatusCode.OK { description = "application/pdf" }
                    HttpStatusCode.BadRequest { description = RECTIFY_BAD_REQUEST }
                    HttpStatusCode.NotFound { description = "Not found or another account's (code: invoices.not_found)" }
                    HttpStatusCode.Conflict { description = RECTIFY_CONFLICT }
                }
            }

            post("/invoices/{id}/rectifications") {
                val user = call.getKasifyUser()
                val invoice = invoiceService.getForAccount(call.pathUuid("id", "Invoice id"), user.accountId)
                val booking = bookingsRepository.getBooking(invoice.bookingId) ?: throw notFound()
                val property = call.getProperty(propertiesRepository, booking.propertyId)
                authorizationService.requireOwner(user, property)
                val request = call.receive<RectifyInvoiceRequest>()
                call.respond(HttpStatusCode.Created, invoiceService.rectify(invoice, booking, property, request, user.userId))
            }.describe {
                tag("Invoicing")
                summary = "Rectify an invoice"
                description =
                    "Issues a rectifying invoice (own series, R2026-0001…) of the original invoice: it cancels the lines " +
                    "invoiced so far and adds the corrected ones, so its total is the difference. `booking_cancelled` " +
                    "cancels everything; `amounts_changed` takes the corrected charges (saved, still locked); " +
                    "`recipient_changed` the corrected recipient; `other` needs a note."
                parameters { path("id") { description = "Id of the original invoice" } }
                requestBody {
                    required = true
                    schema = jsonSchema<RectifyInvoiceRequest>()
                }
                responses {
                    HttpStatusCode.Created {
                        description = "The rectifying invoice"
                        schema = jsonSchema<Invoice>()
                    }
                    HttpStatusCode.BadRequest { description = RECTIFY_BAD_REQUEST }
                    HttpStatusCode.NotFound { description = "Not found or another account's (code: invoices.not_found)" }
                    HttpStatusCode.Conflict { description = RECTIFY_CONFLICT }
                }
            }
        }
    }
}

private fun notFound() = NotFoundException(Errors.ERROR_INVOICES_NOT_FOUND, code = Errors.CODE_INVOICES_NOT_FOUND)
