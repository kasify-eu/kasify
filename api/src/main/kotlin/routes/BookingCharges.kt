package eu.kasify.routes

import eu.kasify.authenticatedAndRateLimited
import eu.kasify.db.BookingsRepository
import eu.kasify.db.PropertiesRepository
import eu.kasify.model.api.BookingCharges
import eu.kasify.model.api.requests.BookingChargesRequest
import eu.kasify.routes.extensions.getPathBooking
import eu.kasify.routes.extensions.getProperty
import eu.kasify.security.getKasifyUser
import eu.kasify.services.AuthorizationService
import eu.kasify.services.BookingChargesService
import eu.kasify.versionedRouting
import io.ktor.http.HttpStatusCode
import io.ktor.openapi.jsonSchema
import io.ktor.server.application.Application
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.delete
import io.ktor.server.routing.openapi.describe
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.utils.io.ExperimentalKtorApi
import org.koin.ktor.ext.inject

private const val CHARGES_BAD_REQUEST =
    "Invalid charges. Codes: booking_charges.stay_line_required, booking_charges.duplicate_line_type, " +
        "booking_charges.description_required, booking_charges.exemption_reason_required, " +
        "booking_charges.category_fixed_for_type, booking_charges.unsupported_currency, " +
        "booking_charges.invalid (line count, amounts, description length, tax_point_date range)"

private const val CHARGES_CONFLICT =
    "Owner stays have no charges (booking_charges.owner_stay), no tax rate exists for a line's category " +
        "where the property is (booking_charges.no_tax_rate; always so in the Canary Islands, Ceuta and " +
        "Melilla for now), a line forced taxable isn't taxed yet on the tax point date " +
        "(booking_charges.not_taxed_on_date), or the charges are invoiced (booking_charges.locked)"

/** Booking charges and their VAT (specs/booking-charges.md). Owner-only. */
@OptIn(ExperimentalKtorApi::class)
fun Application.configureBookingChargesRouting() {
    val bookingsRepository by inject<BookingsRepository>()
    val propertiesRepository by inject<PropertiesRepository>()
    val authorizationService by inject<AuthorizationService>()
    val chargesService by inject<BookingChargesService>()

    versionedRouting {
        authenticatedAndRateLimited {
            put("/bookings/{id}/charges") {
                val user = call.getKasifyUser()
                val booking = call.getPathBooking(bookingsRepository)
                val property = call.getProperty(propertiesRepository, booking.propertyId)
                authorizationService.requireOwner(user, property)

                val request = call.receive<BookingChargesRequest>()
                val result = chargesService.save(booking, property, request, user.userId)
                call.respond(BookingCharges.from(result.charges, result.warnings))
            }.describe {
                tag("Booking charges")
                summary = "Save booking charges"
                description =
                    "Creates or replaces what the guest was charged, line by line (tax included), and returns " +
                    "each line's VAT treatment, rate, base and tax. All lines are replaced: send the full list. " +
                    "Never changes the booking's own `updated_at`."
                parameters { path("id") { description = "Booking id" } }
                requestBody {
                    required = true
                    schema = jsonSchema<BookingChargesRequest>()
                }
                responses {
                    HttpStatusCode.OK {
                        description = "The saved charges, with `tax_summary` and non-blocking `warnings`"
                        schema = jsonSchema<BookingCharges>()
                    }
                    HttpStatusCode.BadRequest { description = CHARGES_BAD_REQUEST }
                    HttpStatusCode.Forbidden { description = "Caller is not the property owner" }
                    HttpStatusCode.NotFound { description = "Booking not found" }
                    HttpStatusCode.Conflict { description = CHARGES_CONFLICT }
                }
            }

            post("/bookings/{id}/charges/preview") {
                val user = call.getKasifyUser()
                val booking = call.getPathBooking(bookingsRepository)
                val property = call.getProperty(propertiesRepository, booking.propertyId)
                authorizationService.requireOwner(user, property)

                val request = call.receive<BookingChargesRequest>()
                val result = chargesService.preview(booking, property, request, user.userId)
                call.respond(BookingCharges.from(result.charges, result.warnings))
            }.describe {
                tag("Booking charges")
                summary = "Preview booking charges"
                description = "Same body and response as `PUT /bookings/{id}/charges`, without saving anything."
                parameters { path("id") { description = "Booking id" } }
                requestBody {
                    required = true
                    schema = jsonSchema<BookingChargesRequest>()
                }
                responses {
                    HttpStatusCode.OK {
                        description = "The computed charges (not saved)"
                        schema = jsonSchema<BookingCharges>()
                    }
                    HttpStatusCode.BadRequest { description = CHARGES_BAD_REQUEST }
                    HttpStatusCode.Forbidden { description = "Caller is not the property owner" }
                    HttpStatusCode.NotFound { description = "Booking not found" }
                    HttpStatusCode.Conflict { description = CHARGES_CONFLICT }
                }
            }

            delete("/bookings/{id}/charges") {
                val user = call.getKasifyUser()
                val booking = call.getPathBooking(bookingsRepository)
                val property = call.getProperty(propertiesRepository, booking.propertyId)
                authorizationService.requireOwner(user, property)

                chargesService.delete(booking)
                call.respond(HttpStatusCode.NoContent)
            }.describe {
                tag("Booking charges")
                summary = "Delete booking charges"
                parameters { path("id") { description = "Booking id" } }
                responses {
                    HttpStatusCode.NoContent { description = "Charges deleted" }
                    HttpStatusCode.Forbidden { description = "Caller is not the property owner" }
                    HttpStatusCode.NotFound {
                        description = "Booking not found, or it has no charges (code: booking_charges.not_found)"
                    }
                    HttpStatusCode.Conflict { description = "The charges are invoiced (code: booking_charges.locked)" }
                }
            }
        }
    }
}
